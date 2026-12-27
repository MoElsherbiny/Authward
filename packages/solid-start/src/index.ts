/**
 * @authward/solid-start: SolidStart integration. `authHandlers` fills the API route that
 * serves Authward, `authMiddleware` puts the session in `event.locals`,
 * and `forwardCookies` writes an `auth.api` call's cookies from a server function.
 * @packageDocumentation
 */
import {
  type Auth,
  type AuthOptions,
  addSessionCookies,
  type InferSessionData,
  missingCookies,
  readSession,
} from '@authward/core'

/** The signed-in session and user for an Authward instance, or `null`. */
export type ServerSession<O extends AuthOptions> = InferSessionData<O> | null

/** What `authMiddleware` puts in `event.locals`. Add it to `RequestEventLocals`. */
export interface AuthLocals<O extends AuthOptions> {
  user: NonNullable<ServerSession<O>>['user'] | null
  session: NonNullable<ServerSession<O>>['session'] | null
}

/** The part of SolidStart's `APIEvent` and `FetchEvent` this package uses. */
export interface SolidEvent {
  readonly request: Request
  readonly locals: object
  readonly response: { readonly headers: Headers }
}

/** An API route handler. */
export type ApiHandler = (event: { request: Request }) => Promise<Response>

/** The method exports of the auth API route. */
export interface AuthHandlers {
  readonly GET: ApiHandler
  readonly POST: ApiHandler
  readonly PUT: ApiHandler
  readonly PATCH: ApiHandler
  readonly DELETE: ApiHandler
  readonly OPTIONS: ApiHandler
}

/**
 * The exports of `src/routes/api/auth/[...auth].ts`.
 * @example
 * export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = authHandlers(auth)
 */
export function authHandlers<O extends AuthOptions>(auth: Auth<O>): AuthHandlers {
  const handle: ApiHandler = ({ request }) => auth.handler(request)
  return { GET: handle, POST: handle, PUT: handle, PATCH: handle, DELETE: handle, OPTIONS: handle }
}

/**
 * Reads the session from a request. Pass the event from `getRequestEvent()` as well, unless
 * `authMiddleware` already loads the session: without it the session is never extended.
 */
export async function getSession<O extends AuthOptions>(
  auth: Auth<O>,
  request: Request,
  event?: Pick<SolidEvent, 'response'>,
): Promise<ServerSession<O>> {
  const canSetCookies = event !== undefined
  const { data, cookies } = await readSession<O>(auth, request.headers, { canSetCookies })
  for (const line of cookies) event?.response.headers.append('set-cookie', line)
  return data
}

const underBase = (pathname: string, basePath: string): boolean =>
  pathname === basePath || pathname.startsWith(`${basePath}/`)

/** The hooks {@link authMiddleware} makes for `createMiddleware`. */
export interface AuthMiddleware {
  /** Reads the session into `event.locals`. */
  readonly onRequest: (event: SolidEvent) => Promise<void>
  /** Sends the new cookie of a session that was extended. */
  readonly onBeforeResponse: (
    event: SolidEvent,
    response: { body?: unknown },
  ) => Response | undefined
}

/**
 * The hooks for `createMiddleware` in `src/middleware.ts`: sets `event.locals.user` and
 * `event.locals.session`, `null` when signed out. A session in use is extended, and its new
 * cookie is sent. Auth routes are left alone. Next to hooks of your own, pass arrays.
 * @example
 * export default createMiddleware(authMiddleware(auth))
 */
export function authMiddleware<O extends AuthOptions>(auth: Auth<O>): AuthMiddleware {
  // Core refuses any other path that ends in a slash.
  const basePath = auth.options.basePath === '/' ? '' : (auth.options.basePath ?? '/api/auth')
  const pending = new WeakMap<Request, readonly string[]>()
  return {
    async onRequest(event) {
      if (underBase(new URL(event.request.url).pathname, basePath)) return
      const { data, cookies } = await readSession<O>(auth, event.request.headers)
      const locals = event.locals as AuthLocals<O>
      locals.user = data?.user ?? null
      locals.session = data?.session ?? null
      pending.set(event.request, cookies)
    },
    // Added at the end, so a sign-in or sign-out by the route wins over the old session.
    onBeforeResponse(event, { body }) {
      const cookies = pending.get(event.request) ?? []
      if (body instanceof Response) return addSessionCookies(body, cookies)
      const { headers } = event.response
      for (const line of missingCookies(headers, cookies)) headers.append('set-cookie', line)
      return undefined
    },
  }
}

/**
 * Appends every cookie of an `auth.api` response to the response SolidStart is building, for
 * a `"use server"` function: pass `getRequestEvent()`.
 * @example
 * forwardCookies(getRequestEvent(), response)
 */
export function forwardCookies(event: Pick<SolidEvent, 'response'>, response: Response): void {
  for (const line of response.headers.getSetCookie()) {
    event.response.headers.append('set-cookie', line)
  }
}
