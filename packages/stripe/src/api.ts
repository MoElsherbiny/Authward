import type { AuthContext, FetchFn, Logger } from '@authward/core'
import { stripeError } from './errors'
import { type FormValue, toForm } from './form'
import type { ResolvedStripe, StripeClientLike } from './types'

const BASE = 'https://api.stripe.com'
const TIMEOUT = 20_000
const ATTEMPTS = 3

type Row = Record<string, unknown>

/** What Stripe answered. */
interface Answer {
  readonly status: number
  readonly body: Row
}

/** Sends requests to Stripe's API. */
export interface StripeApi {
  get(path: string): Promise<Row>
  /** @param key makes a repeat of the same request safe. Random when left out. */
  post(path: string, params: Readonly<Record<string, FormValue>>, key?: string): Promise<Row>
  /** Deletes or cancels something. Already gone counts as done. */
  remove(path: string): Promise<void>
}

/** A path with ids in it, encoded so an id can never reach another route. */
export function apiPath(strings: TemplateStringsArray, ...ids: readonly string[]): string {
  return strings.reduce(
    (path, part, index) => `${path}${encodeURIComponent(ids[index - 1] ?? '')}${part}`,
  )
}

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null

/** The code Stripe gives an error, such as `resource_missing`. Never its message. */
function codeOf(body: Row): string {
  const error = isRow(body.error) ? body.error : body
  return String(error.code ?? error.type ?? 'unknown')
}

/** Another try can help: Stripe is busy, had a fault, or the same key is in use right now. */
const isTemporary = (status: number): boolean => status === 409 || status === 429 || status >= 500

const pause = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, milliseconds))

type Send = (method: string, path: string, body: string | undefined, key: string) => Promise<Answer>

function overFetch(settings: ResolvedStripe, fetcher: FetchFn): Send {
  return async (method, path, body, key) => {
    const headers: Record<string, string> = {
      authorization: `Bearer ${settings.apiKey}`,
      'stripe-version': settings.apiVersion,
    }
    if (method === 'POST') {
      headers['content-type'] = 'application/x-www-form-urlencoded'
      headers['idempotency-key'] = key
    }
    const response = await fetcher(`${BASE}${path}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
      // Stripe never redirects, and following one would send the key elsewhere.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT),
    })
    const parsed: unknown = await response.json().catch(() => ({}))
    return { status: response.status, body: isRow(parsed) ? parsed : {} }
  }
}

async function withRetries(send: () => Promise<Answer>): Promise<Answer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const answer = await send()
      if (attempt === ATTEMPTS || !isTemporary(answer.status)) return answer
    } catch (error) {
      if (attempt === ATTEMPTS) throw error
    }
    await pause(200 * 2 ** attempt * (0.5 + Math.random() / 2))
  }
}

function fetchApi(settings: ResolvedStripe, fetcher: FetchFn, logger: Logger): StripeApi {
  const send = overFetch(settings, fetcher)
  async function call(
    method: string,
    path: string,
    body?: string,
    key: string = crypto.randomUUID(),
  ): Promise<Answer> {
    try {
      return await withRetries(() => send(method, path, body, key))
    } catch (error) {
      logger.error('stripe: no answer', { method, path: path.split('?')[0] })
      throw stripeError('STRIPE_REQUEST_FAILED', error)
    }
  }
  const refused = (method: string, path: string, { status, body }: Answer) => {
    // The code says what is wrong. Stripe's message can quote an address or a card.
    logger.error('stripe: request refused', {
      method,
      path: path.split('?')[0],
      status,
      code: codeOf(body),
    })
    return stripeError('STRIPE_REQUEST_FAILED', new Error(codeOf(body)))
  }
  return {
    async get(path) {
      const answer = await call('GET', path)
      if (answer.status !== 200) throw refused('GET', path, answer)
      return answer.body
    },
    async post(path, params, key) {
      const answer = await call('POST', path, toForm(params), key)
      if (answer.status !== 200) throw refused('POST', path, answer)
      return answer.body
    },
    async remove(path) {
      const answer = await call('DELETE', path)
      if (answer.status !== 200 && answer.status !== 404) throw refused('DELETE', path, answer)
    },
  }
}

/** The official client retries and signs requests itself, so this only shapes calls and errors. */
function clientApi(settings: ResolvedStripe, client: StripeClientLike, logger: Logger): StripeApi {
  const { apiVersion } = settings
  async function call(method: string, path: string, params?: Row, key?: string): Promise<Row> {
    const options = { apiVersion, ...(key ? { idempotencyKey: key } : {}) }
    const answer = await client.rawRequest(method, path, params, options)
    return isRow(answer) ? answer : {}
  }
  const guarded = async (method: string, path: string, work: Promise<Row>): Promise<Row> => {
    try {
      return await work
    } catch (error) {
      const code = isRow(error) ? codeOf(error) : 'unknown'
      logger.error('stripe: request failed', { method, path: path.split('?')[0], code })
      throw stripeError('STRIPE_REQUEST_FAILED', new Error(code))
    }
  }
  return {
    get: (path) => guarded('GET', path, call('GET', path)),
    post: (path, params, key) =>
      guarded('POST', path, call('POST', path, { ...params }, key ?? crypto.randomUUID())),
    async remove(path) {
      const gone = (error: unknown): Row => {
        if (isRow(error) && error.statusCode === 404) return {}
        throw error
      }
      await guarded('DELETE', path, call('DELETE', path).catch(gone))
    },
  }
}

/** The API over the injected client, or over `fetch` with the API key. */
export function createStripeApi(context: AuthContext, settings: ResolvedStripe): StripeApi {
  return settings.client
    ? clientApi(settings, settings.client, context.logger)
    : fetchApi(settings, settings.fetch ?? context.resolved.fetch, context.logger)
}
