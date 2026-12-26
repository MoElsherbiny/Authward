import type { ClientResult, FetchOptions, HttpMethod } from './fetch-types'
import type { Fetcher, FetchRequest } from './fetcher'
import type { SessionChange } from './session-store'

/** `['signIn', 'email']` becomes `/sign-in/email`. */
export function toPath(keys: readonly string[]): string {
  return `/${keys.map((key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)).join('/')}`
}

/** Routes that change state without a body, so they need POST. */
const POST_WITHOUT_BODY = new Set([
  '/sign-out',
  '/revoke-sessions',
  '/revoke-other-sessions',
  '/delete-user/cancel',
])

/** Routes that change who is signed in. A success refetches the session everywhere. */
const SESSION_ROUTES = [
  '/sign-in',
  '/sign-up',
  '/sign-out',
  '/revoke-',
  '/change-',
  '/delete-user',
  '/reset-password',
  '/verify-email',
  '/update-user',
]

/** Settings for {@link createProxy}. */
export interface ProxyConfig {
  readonly fetcher: Fetcher
  /** Extra methods for paths, from plugins. */
  readonly pathMethods?: Readonly<Record<string, HttpMethod>>
  /** Extra path prefixes that change who is signed in, from plugins. */
  readonly sessionRoutes?: readonly string[]
  /** Called after a request that changed the session succeeds, with what its answer tells. */
  readonly onSessionChange: (change: SessionChange<unknown>) => void
}

function knownMethod(config: ProxyConfig, path: string): HttpMethod | undefined {
  return config.pathMethods?.[path] ?? (POST_WITHOUT_BODY.has(path) ? 'POST' : undefined)
}

function guessMethod(input: unknown): HttpMethod {
  const hasQueryOnly = typeof input === 'object' && input !== null && 'query' in input
  return input === undefined || hasQueryOnly ? 'GET' : 'POST'
}

/**
 * What a successful answer says about the session. `undefined` means it did not change yet,
 * such as a redirect to a provider.
 */
function changeFrom(path: string, data: unknown): SessionChange<unknown> | undefined {
  if (path === '/sign-out') return { data: null }
  if (typeof data !== 'object' || data === null) return {}
  const answer = data as Readonly<Record<string, unknown>>
  if (answer.redirect === true) return undefined
  // Sign-in answers with the session itself. Sign-up answers with the user only.
  if (answer.user && answer.session) return { data }
  return { pending: Boolean(answer.user) && answer.signedIn !== false }
}

async function send(
  config: ProxyConfig,
  path: string,
  input: unknown,
  options: FetchOptions | undefined,
): Promise<ClientResult<unknown>> {
  const request = (method: HttpMethod): FetchRequest => {
    if (method !== 'GET') return { path, method, body: input, options }
    const query = (input as { query?: Record<string, unknown> } | undefined)?.query
    return { path, method, options, ...(query ? { query } : {}) }
  }
  const known = options?.method ?? knownMethod(config, path)
  const result = await config.fetcher(request(known ?? guessMethod(input)))
  // The guess was wrong: a POST without a body. The server did nothing yet, so ask again.
  const retry = !known && input === undefined && result.error?.status === 405
  return retry ? config.fetcher(request('POST')) : result
}

function reportChange(config: ProxyConfig, path: string, result: ClientResult<unknown>): void {
  const routes = [...SESSION_ROUTES, ...(config.sessionRoutes ?? [])]
  if (result.error || !routes.some((route) => path.startsWith(route))) return
  const change = changeFrom(path, result.data)
  if (change) config.onSessionChange(change)
}

/**
 * Builds the nested client: `client.signIn.email(body)` sends `POST /sign-in/email`.
 * GET routes take `{ query }`. Any property chain becomes a path, so plugin routes
 * work without extra code.
 */
export function createProxy(config: ProxyConfig, keys: readonly string[] = []): unknown {
  const call = async (input?: unknown, options?: FetchOptions): Promise<unknown> => {
    const path = toPath(keys)
    const result = await send(config, path, input, options)
    reportChange(config, path, result)
    return result
  }
  return new Proxy(call, {
    get(_target, key) {
      if (typeof key !== 'string' || key === 'then') return undefined
      return createProxy(config, [...keys, key])
    },
  })
}
