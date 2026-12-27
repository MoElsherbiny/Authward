/**
 * @authward/nuxt: Nuxt and Nitro integration for h3 1 and 2. `nuxtHandler` serves the auth
 * routes, `authContext` puts the session on `event.context`, and `forwardCookies` copies the
 * cookies of an `auth.api` call onto the response.
 * @packageDocumentation
 */
import {
  type Auth,
  type AuthOptions,
  addSessionCookies,
  type InferSessionData,
  isAuthwardError,
  readSession,
} from '@authward/core'
import {
  appendSetCookie,
  canSetCookie,
  headersOf,
  type NuxtEvent,
  pathOf,
  webRequestOf,
} from './event'

export type { NodeResponseLike, NuxtEvent } from './event'

/** The signed-in session and user for an Authward instance, or `null`. */
export type ServerSession<O extends AuthOptions> = InferSessionData<O> | null

/** What `authContext` puts on `event.context`. */
export interface AuthContextValues<O extends AuthOptions> {
  user: NonNullable<ServerSession<O>>['user'] | null
  session: NonNullable<ServerSession<O>>['session'] | null
}

/** Settings for {@link nuxtHandler}. */
export interface NuxtHandlerOptions {
  /** Trust `X-Forwarded-Proto` from a proxy you run, on Node.js. Default `false`. */
  readonly trustProxy?: boolean
  /** The largest body read on Node.js, in bytes. Default `advanced.maxBodySize`, else 1 MiB. */
  readonly maxBodySize?: number
}

/**
 * The event handler for `server/api/auth/[...all].ts`.
 * @example
 * export default defineEventHandler(nuxtHandler(auth))
 */
export function nuxtHandler<O extends AuthOptions>(
  auth: Auth<O>,
  options: NuxtHandlerOptions = {},
): (event: NuxtEvent) => Promise<Response> {
  const maxBodySize = options.maxBodySize ?? auth.options.advanced?.maxBodySize
  const settings = {
    trustProxy: options.trustProxy === true,
    ...(maxBodySize === undefined ? {} : { maxBodySize }),
  }
  return async (event) => {
    try {
      return await auth.handler(await webRequestOf(event, settings))
    } catch (error) {
      // The body was too large or the request was broken, so Authward never saw it.
      if (!isAuthwardError(error)) throw error
      return Response.json(error.toJSON(), {
        status: error.status,
        headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
      })
    }
  }
}

/**
 * Server middleware for `server/middleware/auth.ts` that sets `event.context.user` and
 * `event.context.session`, `null` when signed out. A session in use is extended, and its new
 * cookie is sent. The auth routes are skipped. It answers nothing itself.
 * @example
 * export default defineEventHandler(authContext(auth))
 */
export function authContext<O extends AuthOptions>(
  auth: Auth<O>,
): (event: NuxtEvent, next?: () => unknown) => Promise<unknown> {
  // Core refuses any other path that ends in a slash.
  const basePath = auth.options.basePath === '/' ? '' : (auth.options.basePath ?? '/api/auth')
  return async (event, next) => {
    const path = pathOf(event)
    if (path === basePath || path.startsWith(`${basePath}/`)) return undefined
    const canSetCookies = canSetCookie(event)
    const { data, cookies } = await readSession<O>(auth, headersOf(event), { canSetCookies })
    const context = event.context as AuthContextValues<O>
    context.user = data?.user ?? null
    context.session = data?.session ?? null
    if (cookies.length === 0) return undefined
    // h3 2 puts headers set here after those of a returned Response, where an old session would
    // win over a sign-in by the route. h3 1 puts them first and passes no `next`.
    const answer = await next?.()
    if (answer instanceof Response) return addSessionCookies(answer, cookies)
    for (const line of cookies) appendSetCookie(event, line)
    return answer
  }
}

/**
 * Reads the session in a server route. A session in use is extended, and its new cookie is
 * added to the event's response.
 */
export async function getSession<O extends AuthOptions>(
  auth: Auth<O>,
  event: NuxtEvent,
): Promise<ServerSession<O>> {
  const canSetCookies = canSetCookie(event)
  const { data, cookies } = await readSession<O>(auth, headersOf(event), { canSetCookies })
  for (const line of cookies) appendSetCookie(event, line)
  return data
}

/**
 * Copies every cookie an `auth.api` response sets onto the event's response, for calls made
 * with `asResponse: true` in a server route that answers with something else.
 */
export function forwardCookies(event: NuxtEvent, response: Response): void {
  for (const line of response.headers.getSetCookie()) appendSetCookie(event, line)
}
