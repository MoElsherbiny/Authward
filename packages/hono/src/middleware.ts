import { addSessionCookies, readSession } from '@authward/core'
import type { Context, MiddlewareHandler } from 'hono'

/** Anything with a Web-standard handler, such as the result of `createAuth`. */
export interface HasHandler {
  readonly handler: (request: Request) => Promise<Response>
  readonly api: object
}

/** What {@link sessionMiddleware} puts on the context. */
export interface AuthVariables<U = unknown, S = unknown> {
  user: U | null
  session: S | null
}

/**
 * A Hono handler that serves every Authward route.
 * @example
 * app.all('/api/auth/*', authHandler(auth))
 */
export function authHandler(auth: HasHandler): (c: Context) => Promise<Response> {
  return (c) => auth.handler(c.req.raw)
}

/**
 * Reads the session once per request and puts `user` and `session` on the context,
 * as `null` when signed out. A session in use is extended, and its new cookie is sent.
 * @example
 * const app = new Hono<{ Variables: AuthVariables }>()
 * app.use('*', sessionMiddleware(auth))
 */
export function sessionMiddleware(auth: HasHandler): MiddlewareHandler {
  return async (c, next) => {
    const { data, cookies } = await readSession(auth, c.req.raw.headers)
    c.set('user', data?.user ?? null)
    c.set('session', data?.session ?? null)
    await next()
    // Added last: Hono drops a returned Response's own cookies when earlier ones are pending.
    const response = addSessionCookies(c.res, cookies)
    if (response !== c.res) c.res = response
  }
}

/** Answers 401 unless {@link sessionMiddleware} found a signed-in user. */
export function requireSession(): MiddlewareHandler {
  return async (c, next) => {
    if (!c.get('user')) return c.json({ code: 'UNAUTHORIZED', message: 'Sign in first.' }, 401)
    await next()
    return undefined
  }
}
