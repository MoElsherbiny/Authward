/**
 * @authward/tanstack-start: TanStack Start integration. `authHandlers` fills the server
 * route that serves Authward, `authContext` is a request middleware that puts the session in
 * the context, and `getSession` and `cookieHeaders` serve server functions.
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

/** What `authContext` adds to the middleware context. */
export interface AuthContextValues<O extends AuthOptions> {
  user: NonNullable<ServerSession<O>>['user'] | null
  session: NonNullable<ServerSession<O>>['session'] | null
}

/** A server route handler: TanStack Start passes the request in its first argument. */
export type ServerRouteHandler = (ctx: { request: Request }) => Promise<Response>

/** The method handlers for `server.handlers` of the auth route. */
export interface AuthHandlers {
  readonly GET: ServerRouteHandler
  readonly POST: ServerRouteHandler
  readonly PUT: ServerRouteHandler
  readonly PATCH: ServerRouteHandler
  readonly DELETE: ServerRouteHandler
  readonly OPTIONS: ServerRouteHandler
}

/**
 * The handlers for `src/routes/api/auth/$.ts`.
 * @example
 * export const Route = createFileRoute('/api/auth/$')({ server: { handlers: authHandlers(auth) } })
 */
export function authHandlers<O extends AuthOptions>(auth: Auth<O>): AuthHandlers {
  const handle: ServerRouteHandler = ({ request }) => auth.handler(request)
  return { GET: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle, OPTIONS: handle }
}

/**
 * Reads the session from a request, in a server function or a server route. It can't set
 * cookies, so it never extends the session: {@link authContext} does.
 */
export async function getSession<O extends AuthOptions>(
  auth: Auth<O>,
  request: Request,
): Promise<ServerSession<O>> {
  return (await readSession<O>(auth, request.headers, { canSetCookies: false })).data
}

/** The arguments TanStack Start passes to a request middleware's `server` function. */
export interface MiddlewareArgs<R> {
  readonly request: Request
  next(options: { context: object }): R | Promise<R>
}

const underBase = (pathname: string, basePath: string): boolean =>
  pathname === basePath || pathname.startsWith(`${basePath}/`)

/**
 * A request middleware body that adds `user` and `session` (`null` when signed out) to the
 * context, extends a session in use and adds its new cookie to the response. Auth routes pass
 * through without a session read.
 * @example
 * export const authMiddleware = createMiddleware().server(authContext(auth))
 */
export function authContext<O extends AuthOptions>(
  auth: Auth<O>,
): <R extends { response: Response }>(
  args: MiddlewareArgs<R>,
) => Promise<R & { context: AuthContextValues<O> }> {
  // Core refuses any other path that ends in a slash.
  const basePath = auth.options.basePath === '/' ? '' : (auth.options.basePath ?? '/api/auth')
  const run = async <R extends { response: Response }>({ request, next }: MiddlewareArgs<R>) => {
    if (underBase(new URL(request.url).pathname, basePath)) return next({ context: {} })
    const { data, cookies } = await readSession<O>(auth, request.headers)
    const context: AuthContextValues<O> = {
      user: data?.user ?? null,
      session: data?.session ?? null,
    }
    const result = await next({ context })
    const response = addSessionCookies(result.response, cookies)
    return response === result.response ? result : { ...result, response }
  }
  // TanStack Start reads the type of the context from the type of the result.
  return run as ReturnType<typeof authContext<O>>
}

/**
 * The `Set-Cookie` headers of an `auth.api` response made with `asResponse: true`. In a server
 * function, pass them all at once: `setResponseHeader('set-cookie', headers.getSetCookie())`. A
 * second call would replace the first. A server route can return them.
 */
export function cookieHeaders(response: Response): Headers {
  const headers = new Headers()
  for (const line of response.headers.getSetCookie()) headers.append('set-cookie', line)
  return headers
}
