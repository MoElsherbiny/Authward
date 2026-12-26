import { createHmac } from 'node:crypto'

type Row = Record<string, unknown>

/** A subscription inside the fake, with the fields the plugin reads. */
export interface FakeSubscription {
  id: string
  customer: string
  status: string
  cancel_at_period_end: boolean
  trial_start: number | null
  trial_end: number | null
  ended_at: number | null
  metadata: Row
  items: {
    data: {
      id: string
      price: { id: string }
      quantity: number
      current_period_start: number
      current_period_end: number
    }[]
  }
}

/** One request the fake got. */
export interface FakeRequest {
  readonly method: string
  readonly path: string
  readonly form: URLSearchParams
  readonly headers: Headers
}

export const WEBHOOK_SECRET = 'whsec_test_secret'
const DAY = 86_400
const seconds = () => Math.floor(Date.now() / 1000)
const json = (body: unknown, status = 200) => Response.json(body, { status })
const missing = () =>
  json({ error: { type: 'invalid_request_error', code: 'resource_missing' } }, 404)

/** Stripe's API in memory, behind a `fetch`. Never talks to the network. */
export class FakeStripe {
  readonly requests: FakeRequest[] = []
  readonly customers: Map<string, Row> = new Map()
  readonly subscriptions: Map<string, FakeSubscription> = new Map()
  /** Answers to give instead, first come first served: a status, or a network error. */
  readonly failures: (number | 'network')[] = []
  /** Runs before each answer, to hold one request back while another goes on. */
  beforeAnswer: (request: FakeRequest) => Promise<void> | void = () => undefined
  /** Runs before each request is looked at, as if it were still on its way. */
  beforeRequest: (request: FakeRequest) => Promise<void> | void = () => undefined
  private readonly answered = new Map<string, { body: string; answer: Row }>()
  private next = 1

  readonly fetch: typeof fetch = async (input, init) => {
    const source = new Request(input, init)
    const url = new URL(source.url)
    if (url.origin !== 'https://api.stripe.com') throw new Error(`unexpected host ${url.origin}`)
    const text = await source.text()
    const request: FakeRequest = {
      method: source.method,
      path: url.pathname,
      form: new URLSearchParams(text),
      headers: source.headers,
    }
    this.requests.push(request)
    await this.beforeRequest(request)
    const failure = this.failures.shift()
    if (failure === 'network') throw new TypeError('connection reset')
    if (failure) return json({ error: { type: 'api_error', message: 'card 4242 of ada' } }, failure)
    const key = request.headers.get('idempotency-key')
    const before = key ? this.answered.get(key) : undefined
    if (before) return json(before.answer, before.body === text ? 200 : 400)
    const response = this.route(request)
    const body = (await response.clone().json()) as Row
    if (key) this.answered.set(key, { body: text, answer: body })
    await this.beforeAnswer(request)
    return response
  }

  /** Requests of one kind, such as `POST /v1/customers`. */
  calls(method: string, path: string | RegExp): FakeRequest[] {
    return this.requests.filter(
      (request) =>
        request.method === method &&
        (typeof path === 'string' ? request.path === path : path.test(request.path)),
    )
  }

  /** What Checkout does once the buyer has paid. */
  subscribe(checkout: FakeRequest): FakeSubscription {
    const { form } = checkout
    const now = seconds()
    const trial = Number(form.get('subscription_data[trial_period_days]') ?? 0)
    const subscription: FakeSubscription = {
      id: `sub_${this.next++}`,
      customer: form.get('customer') ?? '',
      status: trial ? 'trialing' : 'active',
      cancel_at_period_end: false,
      trial_start: trial ? now : null,
      trial_end: trial ? now + trial * DAY : null,
      ended_at: null,
      metadata: {},
      items: {
        data: [
          {
            id: `si_${this.next++}`,
            price: { id: form.get('line_items[0][price]') ?? '' },
            quantity: Number(form.get('line_items[0][quantity]')),
            current_period_start: now,
            current_period_end: now + 30 * DAY,
          },
        ],
      },
    }
    this.subscriptions.set(subscription.id, subscription)
    return subscription
  }

  private route(request: FakeRequest): Response {
    const [, , resource = '', id = ''] = request.path.split('/')
    if (resource === 'customers') return this.customer(request, id)
    if (resource === 'checkout')
      return json({ url: `https://checkout.stripe.com/c/${this.next++}` })
    if (resource === 'billing_portal') return json({ url: 'https://billing.stripe.com/p/1' })
    if (resource === 'subscriptions') return this.subscription(request, id)
    if (resource === 'subscription_items') return this.item(request, id)
    return missing()
  }

  private customer({ method, form }: FakeRequest, id: string): Response {
    if (method === 'DELETE')
      return this.customers.delete(id) ? json({ id, deleted: true }) : missing()
    const customer = {
      ...this.customers.get(id),
      ...Object.fromEntries(form),
      id: id || `cus_${this.next++}`,
    }
    this.customers.set(customer.id, customer)
    return json(customer)
  }

  private subscription({ method, form }: FakeRequest, id: string): Response {
    const found = this.subscriptions.get(id)
    if (!found) return missing()
    const [item] = found.items.data
    if (method === 'DELETE') Object.assign(found, { status: 'canceled', ended_at: seconds() })
    if (method === 'POST') {
      const cancel = form.get('cancel_at_period_end')
      if (cancel !== null) found.cancel_at_period_end = cancel === 'true'
      const price = form.get('items[0][price]')
      if (item && price) item.price = { id: price }
      if (item && form.has('items[0][quantity]'))
        item.quantity = Number(form.get('items[0][quantity]'))
    }
    return json(found)
  }

  private item({ form }: FakeRequest, id: string): Response {
    for (const subscription of this.subscriptions.values())
      for (const item of subscription.items.data)
        if (item.id === id) {
          item.quantity = Number(form.get('quantity'))
          return json(item)
        }
    return missing()
  }
}

/** The header Stripe would send with this body. */
export function signatureFor(
  payload: string,
  secret: string = WEBHOOK_SECRET,
  at: number = seconds(),
) {
  const signature = createHmac('sha256', secret).update(`${at}.${payload}`).digest('hex')
  return `t=${at},v1=${signature}`
}
