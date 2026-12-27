/**
 * @authward/react-router: React Router 7 (framework mode) and Remix integration. One
 * resource route serves the auth routes; `getSession` and `requireSession` read the session in
 * loaders and actions; `cookieHeaders` carries an `auth.api` call's cookies into a response.
 * @packageDocumentation
 */
import {
  type Auth,
  type AuthOptions,
  addSessionCookies,
  type InferSessionData,
  readSession,
} from '@authward/core'

/** The signed-in session and user for an Authward instance, or `null`. */
export type ServerSession<O extends AuthOptions> = InferSessionData<O> | null

/** The part of React Router's loader and action arguments this package uses. */
export interface RouteArgs {
  readonly request: Request
}

/** A loader or action that answers with a `Response`. */
export type RouteHandler = (args: RouteArgs) => Promise<Response>

/** The `loader` and `action` exports of the auth resource route. */
export interface AuthRoute {
  readonly loader: RouteHandler
  readonly action: RouteHandler
}

/**
 * The exports for the resource route that serves Authward, `app/routes/api.auth.$.ts`.
 * `loader` answers GET and HEAD, `action` answers POST and the other methods.
 * @example
 * export const { loader, action } = authRoute(auth)
 */
export function authRoute<O extends AuthOptions>(auth: Auth<O>): AuthRoute {
  const handler: RouteHandler = ({ request }) => auth.handler(request)
  return { loader: handler, action: handler }
}

/**
 * Reads the session in a loader or action. A loader's own answer can't carry the new cookie, so
 * the session is not extended here: use {@link sessionMiddleware}, or {@link loadSession}.
 */
export async function getSession<O extends AuthOptions>(
  auth: Auth<O>,
  request: Request,
): Promise<ServerSession<O>> {
  return (await readSession<O>(auth, request.headers, { canSetCookies: false })).data
}

/** What {@link loadSession} returns. */
export interface LoadedSession<O extends AuthOptions> {
  /** The signed-in session and user, or `null`. */
  readonly session: ServerSession<O>
  /** Pass these to `data(value, { headers })` or `redirect(url, { headers })`. */
  readonly headers: Headers
}

/**
 * Reads the session, extends it when it is due, and returns the headers that carry its new
 * cookie. In a loader of a page, also export `headers` from the route, or React Router drops them.
 * @example
 * const { session, headers } = await loadSession(auth, request)
 * return data({ user: session?.user }, { headers })
 */
export async function loadSession<O extends AuthOptions>(
  auth: Auth<O>,
  request: Request,
): Promise<LoadedSession<O>> {
  const read = await readSession<O>(auth, request.headers)
  const headers = new Headers()
  for (const line of read.cookies) headers.append('set-cookie', line)
  return { session: read.data, headers }
}

/** The part of React Router's middleware arguments this package uses. */
export interface MiddlewareArgs<C> {
  readonly request: Request
  readonly context: { set(context: C, value: unknown): void }
}

/**
 * Middleware for the root route: puts the session (or `null`) in a context you made with
 * `createContext`, extends it when it is due and adds the new cookie to the response.
 * @example
 * export const sessionContext = createContext<ServerSession<typeof auth.options>>(null)
 * export const middleware = [sessionMiddleware(auth, sessionContext)]
 * // In a loader: context.get(sessionContext)
 */
export function sessionMiddleware<O extends AuthOptions, C>(
  auth: Auth<O>,
  sessionContext: C,
): (args: MiddlewareArgs<C>, next: () => Promise<Response>) => Promise<Response> {
  // Core refuses any other path that ends in a slash.
  const basePath = auth.options.basePath === '/' ? '' : (auth.options.basePath ?? '/api/auth')
  return async ({ request, context }, next) => {
    const { pathname } = new URL(request.url)
    if (pathname === basePath || pathname.startsWith(`${basePath}/`)) return next()
    const { data, cookies } = await readSession<O>(auth, request.headers)
    context.set(sessionContext, data)
    return addSessionCookies(await next(), cookies)
  }
}

/** Settings for {@link requireSession}. */
export interface RequireSessionOptions {
  /** Where to send a signed-out visitor: a path on this site. Default `/sign-in`. */
  readonly redirectTo?: string
  /** Add the page they asked for as this query parameter, so sign-in can return them there. */
  readonly returnToParam?: string
}

const hasControl = (text: string): boolean =>
  [...text].some((char) => {
    const code = char.charCodeAt(0)
    return code < 0x20 || code === 0x7f
  })

const REFUSED = '@authward/react-router: redirectTo must be a path on this site.'

// Refuses anything a browser could read as another site: absolute or protocol-relative URLs,
// backslashes, control characters (which URL parsers strip), and paths that resolve to `//`.
const siteTarget = (path: string, base: string): URL => {
  const unsafe =
    !path.startsWith('/') || path.startsWith('//') || path.includes('\\') || hasControl(path)
  const target = unsafe ? undefined : new URL(path, base)
  if (!target || target.origin !== new URL(base).origin || target.pathname.startsWith('//')) {
    throw new TypeError(REFUSED)
  }
  return target
}

// The page asked for, with leading slashes collapsed so it can never read as `//host`.
const askedPath = (url: URL): string => `${url.pathname.replace(/^\/+/, '/')}${url.search}`

/**
 * Returns the session, or throws a redirect `Response` that React Router follows, so the rest
 * of the loader runs only for a signed-in visitor.
 * @example
 * const { user } = await requireSession(auth, request, { returnToParam: 'next' })
 */
export async function requireSession<O extends AuthOptions>(
  auth: Auth<O>,
  request: Request,
  options: RequireSessionOptions = {},
): Promise<NonNullable<ServerSession<O>>> {
  const data = await getSession(auth, request)
  if (data) return data
  const target = siteTarget(options.redirectTo ?? '/sign-in', request.url)
  if (options.returnToParam) {
    target.searchParams.set(options.returnToParam, askedPath(new URL(request.url)))
  }
  throw new Response(null, {
    status: 302,
    headers: { location: `${target.pathname}${target.search}` },
  })
}

/**
 * The `Set-Cookie` headers of an `auth.api` response made with `asResponse: true`, to pass to
 * `redirect(url, { headers })` or `data(value, { headers })` from an action.
 * @example
 * const response = await auth.api.signInEmail({
 *   body,
 *   headers: request.headers,
 *   rateLimit: true,
 *   asResponse: true,
 * })
 * return redirect('/account', { headers: cookieHeaders(response) })
 */
export function cookieHeaders(response: Response): Headers {
  const headers = new Headers()
  for (const line of response.headers.getSetCookie()) headers.append('set-cookie', line)
  return headers
}
