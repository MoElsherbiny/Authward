import { type AuthEvent, type AuthOptions, createAuth, createScryptHasher } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { organization } from '@authward/plugins'
import { type StripeOptions, stripe } from '../src/index'
import { FakeStripe, type FakeSubscription, signatureFor, WEBHOOK_SECRET } from './fake-stripe'

export const BASE = 'http://app.test'
export const PLANS = [
  {
    name: 'pro',
    prices: { month: 'price_pro', year: 'price_pro_year' },
    trialDays: 14,
    features: ['export'],
    limits: { projects: 10 },
  },
  {
    name: 'team',
    prices: { month: 'price_team' },
    seats: 'members',
    features: ['export', 'sso'],
    limits: { projects: null },
  },
  { name: 'pack', prices: { month: 'price_pack' }, seats: 'chosen' },
] as const
const URLS = { successURL: '/done', cancelURL: '/pricing' }

/** An app with the plugin and a fake Stripe, and what a test does with them. */
export function app(
  options: Partial<StripeOptions> = {},
  extra: Omit<Partial<AuthOptions>, 'plugins'> = {},
) {
  const fake = new FakeStripe()
  const events: AuthEvent[] = []
  const pending: Promise<unknown>[] = []
  const auth = createAuth({
    secret: 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM',
    database: memoryAdapter(),
    baseURL: BASE,
    onEvent: (event) => void events.push(event),
    advanced: { waitUntil: (work) => void pending.push(work) },
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      password: createScryptHasher({ logN: 10 }),
    },
    user: { deleteUser: { enabled: true } },
    rateLimit: { enabled: false },
    ...extra,
    plugins: [
      organization(),
      stripe({
        ...(options.client ? {} : { apiKey: 'sk_test_1', fetch: fake.fetch }),
        webhookSecret: WEBHOOK_SECRET,
        plans: PLANS,
        ...options,
      }),
    ],
  })

  async function call(path: string, body?: unknown, cookie = '', headers: object = {}) {
    const response = await auth.handler(
      new Request(`${BASE}/api/auth${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { origin: BASE, 'content-type': 'application/json', cookie, ...headers },
        ...(body === undefined
          ? {}
          : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      }),
    )
    const set = response.headers.getSetCookie().map((line) => line.split(';')[0])
    // biome-ignore lint/suspicious/noExplicitAny: answers differ per route and tests read them.
    const data = (await response.json()) as any
    return { status: response.status, data, cookie: set.join('; ') }
  }

  /** Signs someone up and returns how they call the app. */
  async function person(name: string) {
    const email = `${name}@example.com`
    const { data, cookie } = await call('/sign-up/email', {
      name,
      email,
      password: 'correct horse battery',
    })
    const id = data.user.id as string
    return { id, email, call: (path: string, body?: unknown) => call(path, body, cookie) }
  }

  let count = 0
  /** Delivers a webhook event about an object, as it is now or as given. */
  function webhook(type: string, object: object, id = `evt_${++count}`) {
    const payload = JSON.stringify({ id, type, created: 1, data: { object } })
    return call('/stripe/webhook', payload, '', { 'stripe-signature': signatureFor(payload) })
  }

  /** Waits for work done in the background. */
  async function settle() {
    while (pending.length > 0) await Promise.all(pending.splice(0))
  }

  /** Buys a plan from start to finish. */
  async function buy(
    who: Awaited<ReturnType<typeof person>>,
    body: Record<string, unknown>,
  ): Promise<FakeSubscription> {
    const opened = await who.call('/stripe/checkout', { ...URLS, ...body })
    if (opened.status !== 200) throw new Error(`checkout answered ${JSON.stringify(opened.data)}`)
    const checkout = fake.calls('POST', '/v1/checkout/sessions').at(-1)
    if (!checkout) throw new Error('no checkout')
    const subscription = fake.subscribe(checkout)
    await webhook('customer.subscription.created', subscription)
    return subscription
  }

  /** Creates an organization owned by someone and returns its id. */
  async function team(owner: Awaited<ReturnType<typeof person>>): Promise<string> {
    const { data } = await owner.call('/organization/create', { name: 'Acme', slug: 'acme' })
    return (data.organization?.id ?? data.id) as string
  }

  return { auth, fake, events, call, person, webhook, settle, buy, team, URLS }
}
