import { readSession } from '@authward/core'

/** Anything with a Web-standard handler and an API, such as the result of `createAuth`. */
export interface HasHandler {
  readonly handler: (request: Request) => Promise<Response>
  readonly api: object
}

/** What {@link sessionResolver} adds to the context. */
export type AuthContext<U = unknown, S = unknown> = {
  readonly user: U | null
  readonly session: S | null
}

/** The part of Elysia's context {@link sessionResolver} uses. */
export interface ResolverContext {
  readonly request: Request
  readonly set: { headers: Record<string, unknown> }
}

/**
 * An Elysia handler that serves every Authward route. Pass `{ parse: 'none' }` so
 * Elysia leaves the body for Authward to read and check.
 * @example
 * app.all('/api/auth/*', authHandler(auth), { parse: 'none' })
 */
export function authHandler(
  auth: HasHandler,
): (context: { request: Request }) => Promise<Response> {
  return ({ request }) => auth.handler(request)
}

/**
 * Reads the session once per request and adds `user` and `session` to the context, as
 * `null` when signed out. A session in use is extended, and its new cookie is sent.
 * @example
 * app.resolve(sessionResolver<User, Session>(auth)).get('/me', ({ user }) => user)
 */
export function sessionResolver<U = unknown, S = unknown>(
  auth: HasHandler,
): (context: ResolverContext) => Promise<AuthContext<U, S>> {
  return async ({ request, set }) => {
    const { data, cookies } = await readSession(auth, request.headers)
    if (cookies.length > 0) {
      const earlier = set.headers['set-cookie']
      set.headers['set-cookie'] = [...(earlier ? [earlier].flat() : []), ...cookies]
    }
    return {
      user: (data?.user ?? null) as U | null,
      session: (data?.session ?? null) as S | null,
    }
  }
}

/**
 * Answers 401 unless {@link sessionResolver} found a signed-in user. Register it after
 * `resolve`, as `beforeHandle` on a route or a group.
 * @example
 * app.get('/me', ({ user }) => user, { beforeHandle: requireSession() })
 */
export function requireSession(): (context: { user: unknown }) => Response | undefined {
  return ({ user }) =>
    user
      ? undefined
      : Response.json({ code: 'UNAUTHORIZED', message: 'Sign in first.' }, { status: 401 })
}
