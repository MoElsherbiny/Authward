/**
 * @authward/qwik: Qwik City integration. `authEndpoint` serves Authward from one catch-all
 * route, `authPlugin` shares the session through `sharedMap` for `routeLoader$`, and
 * `forwardCookies` writes an `auth.api` call's cookies from a `routeAction$`.
 * @packageDocumentation
 */
import {
  type Auth,
  type AuthOptions,
  forEachSetCookie,
  type InferSessionData,
  parseSetCookie,
  readSession,
  type SetCookieOptions,
} from '@authward/core'

/** The signed-in session and user for an Authward instance, or `null`. */
export type ServerSession<O extends AuthOptions> = InferSessionData<O> | null

/** The `sharedMap` key that holds the session. */
export const SESSION_KEY = 'authward.session'

/** The options Qwik City's `cookie.set` takes. */
export interface QwikCookieOptions {
  /** The path the cookie is sent for. */
  path?: string
  /** The domain the cookie is sent to. */
  domain?: string
  /** Seconds until the cookie expires. */
  maxAge?: number
  /** When the cookie expires, as a date. */
  expires?: Date
  /** Hides the cookie from page scripts. */
  httpOnly?: boolean
  /** Sends the cookie over HTTPS only. */
  secure?: boolean
  /** When other sites may send the cookie along. */
  sameSite?: 'lax' | 'strict' | 'none'
}

/** The part of Qwik City's `RequestEvent` this package uses. */
export interface QwikEvent {
  readonly request: Request
  readonly url: URL
  readonly sharedMap: Map<string, unknown>
  readonly cookie: QwikCookies
  send(response: Response): void
}

/** The part of Qwik City's cookie API this package uses. */
export interface QwikCookies {
  set(name: string, value: string, options?: QwikCookieOptions): void
}

function underBase(pathname: string, basePath: string): boolean {
  return pathname === basePath || pathname.startsWith(`${basePath}/`)
}

/**
 * The `onRequest` export of `src/routes/api/auth/[...auth]/index.ts`.
 * @example
 * export const onRequest = authEndpoint(auth)
 */
export function authEndpoint<O extends AuthOptions>(
  auth: Auth<O>,
): (event: Pick<QwikEvent, 'request' | 'send'>) => Promise<void> {
  return async (event) => event.send(await auth.handler(event.request))
}

function writeCookie(
  cookie: QwikCookies,
  name: string,
  value: string,
  options: SetCookieOptions,
): void {
  const { partitioned: _partitioned, ...rest } = options
  cookie.set(name, value, { ...rest, path: rest.path ?? '/' })
}

/**
 * Reads the session from a request. Pass `event.cookie` as well, unless `authPlugin` already
 * loads the session: without it the session is never extended.
 */
export async function getSession<O extends AuthOptions>(
  auth: Auth<O>,
  request: Request,
  cookie?: QwikCookies,
): Promise<ServerSession<O>> {
  const canSetCookies = cookie !== undefined
  const { data, cookies } = await readSession<O>(auth, request.headers, { canSetCookies })
  for (const line of cookies) {
    const parsed = parseSetCookie(line)
    if (cookie && parsed) writeCookie(cookie, parsed.name, parsed.value, parsed.options)
  }
  return data
}

/**
 * The `onRequest` export of `src/routes/plugin@auth.ts`: puts the session (or `null`) in
 * `sharedMap` under {@link SESSION_KEY} for every page and loader, and skips the auth routes. A
 * session in use is extended, and its new cookie is sent.
 * @example
 * export const onRequest = authPlugin(auth)
 */
export function authPlugin<O extends AuthOptions>(
  auth: Auth<O>,
): (event: Pick<QwikEvent, 'request' | 'url' | 'sharedMap' | 'cookie'>) => Promise<void> {
  // Core refuses any other path that ends in a slash.
  const basePath = auth.options.basePath === '/' ? '' : (auth.options.basePath ?? '/api/auth')
  return async (event) => {
    if (underBase(event.url.pathname, basePath)) return
    event.sharedMap.set(SESSION_KEY, await getSession(auth, event.request, event.cookie))
  }
}

/**
 * The session `authPlugin` stored, in a `routeLoader$` or `routeAction$`.
 * @example
 * export const useUser = routeLoader$((event) => sessionFrom<typeof auth.options>(event)?.user ?? null)
 */
export function sessionFrom<O extends AuthOptions>(
  event: Pick<QwikEvent, 'sharedMap'>,
): ServerSession<O> | null {
  return (event.sharedMap.get(SESSION_KEY) as ServerSession<O> | undefined) ?? null
}

/** Writes every cookie of an `auth.api` response through Qwik City's `cookie.set`. */
export function forwardCookies(cookie: QwikCookies, response: Response): void {
  forEachSetCookie(response, (name, value, options) => writeCookie(cookie, name, value, options))
}
