import type { HttpMethod } from './fetch-types'
import { createFetcher, type Fetcher } from './fetcher'
import type { InferClientMethods, ServerEndpoints, SessionOf } from './path-types'
import { createProxy } from './proxy'
import { createSessionStore, type SessionChange, type SessionStore } from './session-store'

/**
 * A client plugin. Server plugins already add typed methods on their own, so a client
 * plugin is only needed for routes whose HTTP method the client can't guess.
 */
export interface ClientPlugin {
  readonly id: string
  readonly pathMethods?: Readonly<Record<string, HttpMethod>>
  /** Path prefixes that change who is signed in, so the session is refetched after them. */
  readonly sessionRoutes?: readonly string[]
}

/** Settings for {@link createAuthClient}. */
export interface AuthClientOptions {
  /** The server origin. Leave it out when the app and the auth routes share an origin. */
  readonly baseURL?: string
  /** Where the auth routes live. Default `/api/auth`. */
  readonly basePath?: string
  /** A custom `fetch`, for tests, React Native or a proxy. */
  readonly fetch?: typeof fetch
  /** Headers sent with every request. */
  readonly headers?: HeadersInit
  /** HTTP methods for plugin routes the client can't guess. */
  readonly pathMethods?: Readonly<Record<string, HttpMethod>>
  /** Client plugins, matching plugins on the server. */
  readonly plugins?: readonly ClientPlugin[]
  /** Refetch the session when the tab becomes visible again. Default `true`. */
  readonly refetchOnFocus?: boolean
  /**
   * Load the session where there is no page, such as a server render or a Node.js script. Only
   * for a client made for one visitor: a shared one would mix up everybody's sessions.
   */
  readonly loadOnServer?: boolean
  /**
   * Follows provider redirects, such as from `signIn.social`. Default: go there in the
   * browser. React Native apps pass a function that opens the URL in an auth session.
   */
  readonly redirect?: (url: string) => void
}

const SESSION_TIMEOUT = 30_000

// React Native has no AbortSignal.timeout.
function sessionTimeout(): { signal?: AbortSignal } {
  return typeof AbortSignal.timeout === 'function'
    ? { signal: AbortSignal.timeout(SESSION_TIMEOUT) }
    : {}
}

/** The parts every client has, whatever the server's plugins. */
export interface AuthClientBase<S> {
  /** The reactive session. Framework bindings read it. */
  readonly $session: SessionStore<S>
  /** Sends a raw request to any auth route. */
  readonly $fetch: Fetcher
}

/** A client whose methods follow the server's endpoints and plugins. */
export type AuthClient<A> = InferClientMethods<ServerEndpoints<A>> & AuthClientBase<SessionOf<A>>

/**
 * Creates the typed auth client. Pass your server's type, and every endpoint, plugin
 * endpoints included, becomes a typed method.
 * @example
 * import type { auth } from './auth'
 * export const authClient = createAuthClient<typeof auth>({ baseURL: 'https://example.com' })
 * const { data, error } = await authClient.signIn.email({ email, password })
 */
export function createAuthClient<A = unknown>(options: AuthClientOptions = {}): AuthClient<A> {
  const fetcher = createFetcher({
    baseURL: options.baseURL ?? '',
    basePath: options.basePath ?? '/api/auth',
    ...(options.fetch ? { fetch: options.fetch } : {}),
    ...(options.headers ? { headers: options.headers } : {}),
    ...(options.redirect ? { redirect: options.redirect } : {}),
  })
  const $session = createSessionStore<SessionOf<A>>({
    load: () => fetcher({ path: '/get-session', method: 'GET', options: { ...sessionTimeout() } }),
    ...(options.loadOnServer ? { loadOnServer: true } : {}),
    ...(options.refetchOnFocus === undefined ? {} : { refetchOnFocus: options.refetchOnFocus }),
  })
  const pathMethods = Object.assign(
    {},
    ...(options.plugins ?? []).map((plugin) => plugin.pathMethods),
    options.pathMethods,
  ) as Record<string, HttpMethod>
  const methods = createProxy({
    fetcher,
    pathMethods,
    sessionRoutes: (options.plugins ?? []).flatMap((plugin) => plugin.sessionRoutes ?? []),
    onSessionChange: (change) => void $session.notifyChange(change as SessionChange<SessionOf<A>>),
  }) as Record<string | symbol, unknown>
  return new Proxy(methods, {
    get(target, key) {
      if (key === '$session') return $session
      if (key === '$fetch') return fetcher
      return target[key]
    },
  }) as AuthClient<A>
}
