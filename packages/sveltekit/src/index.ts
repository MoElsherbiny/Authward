/**
 * @authward/sveltekit: SvelteKit integration. `authHandle` for `hooks.server.ts` serves the
 * auth routes and puts the session in `event.locals`; `forwardCookies` writes the cookies of
 * an `auth.api` call made inside a form action.
 * @packageDocumentation
 */
import {
  type Auth,
  type AuthOptions,
  addSessionCookies,
  forEachSetCookie,
  type InferSessionData,
  parseSetCookie,
  readSession,
  type SetCookieOptions,
} from '@authward/core'

/** The signed-in session and user for an Authward instance, or `null`. */
export type ServerSession<O extends AuthOptions> = InferSessionData<O> | null

/** What `authHandle` puts in `event.locals`. Add it to `App.Locals` in `app.d.ts`. */
export interface AuthLocals<O extends AuthOptions> {
  user: NonNullable<ServerSession<O>>['user'] | null
  session: NonNullable<ServerSession<O>>['session'] | null
}

/** The part of SvelteKit's `event.cookies` this package uses. */
export interface SvelteKitCookies {
  set(name: string, value: string, options: SetCookieOptions & { path: string }): void
}

/** The part of SvelteKit's `RequestEvent` this package uses. */
export interface SvelteKitEvent {
  readonly request: Request
  readonly url: URL
  readonly locals: object
}

/** The shape of SvelteKit's `Handle`. */
export type SvelteKitHandle = (input: {
  event: SvelteKitEvent
  resolve(event: never, options?: never): Response | Promise<Response>
}) => Promise<Response>

/** Settings for {@link authHandle}. */
export interface AuthHandleOptions {
  /** Pass `building` from `$app/environment`, so prerendering never reads a session. */
  readonly building?: boolean
  /** Read the session for every other request into `event.locals`. Default `true`. */
  readonly loadSession?: boolean
}

const underBase = (pathname: string, basePath: string): boolean =>
  pathname === basePath || pathname.startsWith(`${basePath}/`)

/**
 * The `handle` hook for `src/hooks.server.ts`. Requests under `basePath` go to Authward;
 * every other request gets `event.locals.user` and `event.locals.session`, `null` when
 * signed out, before SvelteKit renders it. A session in use is extended, and its new cookie is
 * added to the response.
 * @example
 * export const handle = authHandle(auth, { building })
 */
export function authHandle<O extends AuthOptions>(
  auth: Auth<O>,
  options: AuthHandleOptions = {},
): SvelteKitHandle {
  // Core refuses any other path that ends in a slash.
  const basePath = auth.options.basePath === '/' ? '' : (auth.options.basePath ?? '/api/auth')
  return async ({ event, resolve }) => {
    const next = resolve as (event: SvelteKitEvent) => Response | Promise<Response>
    if (options.building) return next(event)
    if (underBase(event.url.pathname, basePath)) return auth.handler(event.request)
    if (options.loadSession === false) return next(event)
    const { data, cookies } = await readSession<O>(auth, event.request.headers)
    const locals = event.locals as AuthLocals<O>
    locals.user = data?.user ?? null
    locals.session = data?.session ?? null
    return addSessionCookies(await next(event), cookies)
  }
}

/**
 * Writes every cookie an `auth.api` response sets into SvelteKit's cookie store, for calls
 * made with `asResponse: true` inside a form action or a `+server.ts` route.
 * @example
 * const response = await auth.api.signInEmail({
 *   body,
 *   headers: request.headers,
 *   rateLimit: true,
 *   asResponse: true,
 * })
 * forwardCookies(cookies, response)
 */
export function forwardCookies(cookies: SvelteKitCookies, response: Response): void {
  forEachSetCookie(response, (name, value, options) =>
    cookies.set(name, value, { ...options, path: options.path ?? '/' }),
  )
}

/**
 * Reads the session in a `load` function or a `+server.ts` route. Pass `cookies` too, unless
 * `authHandle` already loads the session: without them it is read but never extended.
 * @example
 * export const load = async ({ request, cookies }) => ({
 *   session: await getSession(auth, request, cookies),
 * })
 */
export async function getSession<O extends AuthOptions>(
  auth: Auth<O>,
  request: Request,
  cookies?: SvelteKitCookies,
): Promise<ServerSession<O>> {
  const canSetCookies = cookies !== undefined
  const read = await readSession<O>(auth, request.headers, { canSetCookies })
  for (const line of read.cookies) {
    const cookie = parseSetCookie(line)
    if (cookie) cookies?.set(cookie.name, cookie.value, { path: '/', ...cookie.options })
  }
  return read.data
}
