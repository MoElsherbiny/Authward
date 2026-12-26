import type { ClientError, ClientResult, FetchOptions, HttpMethod } from './fetch-types'
import { reviveDate } from './revive'

/** Settings the fetcher needs. */
export interface FetcherConfig {
  /** The server origin, for example `https://example.com`. Empty means same origin. */
  readonly baseURL: string
  /** Where the auth routes live. Default `/api/auth`. */
  readonly basePath: string
  /** A `fetch` to use instead of the global one, for tests and React Native. */
  readonly fetch?: typeof fetch
  /** Headers sent with every request. */
  readonly headers?: HeadersInit
  /** Follows `{ url, redirect: true }` answers. Default: go there in the browser. */
  readonly redirect?: (url: string) => void
}

/** One request to an auth route. */
export interface FetchRequest {
  readonly path: string
  readonly method: HttpMethod
  readonly body?: unknown
  readonly query?: Readonly<Record<string, unknown>>
  readonly options?: FetchOptions | undefined
}

/** Sends a request and returns `{ data, error }`. */
export type Fetcher = <T>(request: FetchRequest) => Promise<ClientResult<T>>

function buildUrl(config: FetcherConfig, request: FetchRequest): string {
  const base = `${config.baseURL.replace(/\/$/, '')}${config.basePath}${request.path}`
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries({ ...request.query, ...request.options?.query })) {
    if (value !== undefined && value !== null) params.set(key, String(value))
  }
  const search = params.toString()
  return search ? `${base}?${search}` : base
}

function networkError(error: unknown): ClientError {
  // Aborts arrive as a DOMException, which is not an Error everywhere.
  const { name, message } = (error ?? {}) as { name?: unknown; message?: unknown }
  return {
    status: 0,
    code: name === 'AbortError' ? 'ABORTED' : 'NETWORK_ERROR',
    message: typeof message === 'string' && message ? message : 'The request failed.',
  }
}

/** The wait in `Retry-After`, in seconds. The auth server never sends the date form. */
function retryAfterOf(response: Response): { retryAfter?: number } {
  const value = response.headers.get('retry-after')
  return value && /^\d{1,7}$/.test(value) ? { retryAfter: Number(value) } : {}
}

async function readError(response: Response): Promise<ClientError> {
  const text = await response.text()
  const base = { status: response.status, ...retryAfterOf(response) }
  try {
    const body = JSON.parse(text) as Partial<ClientError>
    return {
      ...base,
      code: typeof body.code === 'string' ? body.code : 'UNKNOWN_ERROR',
      message: typeof body.message === 'string' ? body.message : response.statusText,
      ...(Array.isArray(body.issues) ? { issues: body.issues } : {}),
    }
  } catch {
    return { ...base, code: 'UNKNOWN_ERROR', message: response.statusText }
  }
}

/** Goes to a URL in the browser. Outside a browser it does nothing. */
export function browserRedirect(url: string): void {
  const location = (globalThis as { location?: { href: string } }).location
  if (location && /^https?:\/\//i.test(url)) location.href = url
}

function followRedirect(config: FetcherConfig, data: unknown): void {
  if (typeof data !== 'object' || data === null) return
  const { url, redirect } = data as { url?: unknown; redirect?: unknown }
  if (redirect === true && typeof url === 'string') (config.redirect ?? browserRedirect)(url)
}

function hasRequestBody(request: FetchRequest): boolean {
  if (request.method === 'POST' || request.method === 'PUT' || request.method === 'PATCH') {
    return true
  }
  return request.method === 'DELETE' && request.body !== undefined
}

function parseBody<T>(response: Response, text: string): ClientResult<T> {
  if (!text) return { data: null as T, error: null }
  try {
    return { data: JSON.parse(text, reviveDate) as T, error: null }
  } catch {
    return {
      data: null,
      error: {
        status: response.status,
        code: 'INVALID_RESPONSE',
        message: 'The server returned a response that is not valid JSON.',
      },
    }
  }
}

/**
 * Creates the fetcher every client method uses. It sends cookies, encodes the body as
 * JSON, and turns error responses into `{ error }` instead of throwing. An answer of
 * `{ url, redirect: true }`, such as social sign-in's, sends the browser to `url`.
 */
export function createFetcher(config: FetcherConfig): Fetcher {
  const send = config.fetch ?? ((input, init) => globalThis.fetch(input, init))
  return async <T>(request: FetchRequest): Promise<ClientResult<T>> => {
    const headers = new Headers(config.headers)
    for (const [key, value] of new Headers(request.options?.headers)) headers.set(key, value)
    const init: RequestInit = { method: request.method, headers, credentials: 'include' }
    if (request.options?.signal) init.signal = request.options.signal
    if (hasRequestBody(request)) {
      headers.set('content-type', 'application/json')
      init.body = JSON.stringify(request.body ?? {})
    }
    let parsed: ClientResult<T>
    try {
      const response = await send(buildUrl(config, request), init)
      if (!response.ok) return { data: null, error: await readError(response) }
      parsed = parseBody<T>(response, await response.text())
    } catch (error) {
      // The connection can also drop, or the signal fire, while the body is being read.
      return { data: null, error: networkError(error) }
    }
    if (parsed.error) return parsed
    followRedirect(config, parsed.data)
    return parsed
  }
}
