/**
 * @authward/astro: Astro integration. `astroHandler` serves the auth routes from one API
 * route, `authMiddleware` puts the session in `Astro.locals`, and `forwardCookies` writes the
 * cookies of an `auth.api` call made in an action or an API route.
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

/** What `authMiddleware` puts in `locals`. Add it to `App.Locals` in `src/env.d.ts`. */
export interface AuthLocals<O extends AuthOptions> {
  user: NonNullable<ServerSession<O>>['user'] | null
  session: NonNullable<ServerSession<O>>['session'] | null
}

/** The part of Astro's `context.cookies` this package uses. */
export interface AstroCookies {
  set(name: string, value: string, options?: SetCookieOptions): void
}

/** The part of Astro's `APIContext` this package uses. */
export interface AstroContext {
  readonly request: Request
  readonly url: URL
  readonly locals: object
  readonly isPrerendered?: boolean
}

/** The shape of Astro's `APIRoute`. */
export type AstroRoute = (context: AstroContext) => Promise<Response>

/** The shape of Astro's `MiddlewareHandler`. */
export type AstroMiddleware = (
  context: AstroContext,
  next: () => Promise<Response>,
) => Promise<Response>

/** Settings for {@link authMiddleware}. */
export interface AuthMiddlewareOptions {
  /** Read the session for every on-demand page into `locals`. Default `true`. */
  readonly loadSession?: boolean
}

/**
 * The API route that serves every Authward route, for `src/pages/api/auth/[...all].ts`.
 * @example
 * export const prerender = false
 * export const ALL = astroHandler(auth)
 */
export function astroHandler<O extends AuthOptions>(auth: Auth<O>): AstroRoute {
  return ({ request }) => auth.handler(request)
}

/**
 * Middleware for `src/middleware.ts` that sets `locals.user` and `locals.session`, `null` when
 * signed out. A session in use is extended, and its new cookie is added to the response.
 * Prerendered pages and the auth routes themselves are skipped.
 * @example
 * export const onRequest = authMiddleware(auth)
 */
export function authMiddleware<O extends AuthOptions>(
  auth: Auth<O>,
  options: AuthMiddlewareOptions = {},
): AstroMiddleware {
  // Core refuses any other path that ends in a slash.
  const basePath = auth.options.basePath === '/' ? '' : (auth.options.basePath ?? '/api/auth')
  return async (context, next) => {
    const path = context.url.pathname
    const skip =
      options.loadSession === false ||
      context.isPrerendered === true ||
      path === basePath ||
      path.startsWith(`${basePath}/`)
    if (skip) return next()
    const { data, cookies } = await readSession<O>(auth, context.request.headers)
    const locals = context.locals as AuthLocals<O>
    locals.user = data?.user ?? null
    locals.session = data?.session ?? null
    return addSessionCookies(await next(), cookies)
  }
}

/**
 * Writes every cookie an `auth.api` response sets into Astro's cookie store, for calls made
 * with `asResponse: true` inside an action or an API route.
 */
export function forwardCookies(cookies: AstroCookies, response: Response): void {
  forEachSetCookie(response, (name, value, options) =>
    cookies.set(name, value, { ...options, path: options.path ?? '/' }),
  )
}

/**
 * Reads the session in a page's frontmatter or an API route. Pass `Astro.cookies` too, unless
 * `authMiddleware` already loads the session: without them it is read but never extended.
 * @example
 * const session = await getSession(auth, Astro.request, Astro.cookies)
 */
export async function getSession<O extends AuthOptions>(
  auth: Auth<O>,
  request: Request,
  cookies?: AstroCookies,
): Promise<ServerSession<O>> {
  const canSetCookies = cookies !== undefined
  const read = await readSession<O>(auth, request.headers, { canSetCookies })
  for (const line of read.cookies) {
    const cookie = parseSetCookie(line)
    if (cookie) cookies?.set(cookie.name, cookie.value, { path: '/', ...cookie.options })
  }
  return read.data
}
