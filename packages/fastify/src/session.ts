import { type Auth, type AuthOptions, type InferSessionData, readSession } from '@authward/core'
import { fromNodeHeaders } from '@authward/node'
import type { FastifyReply, FastifyRequest } from 'fastify'

/** The signed-in session and user for an Authward instance, or `null`. */
export type ServerSession<O extends AuthOptions> = InferSessionData<O> | null

/**
 * Reads the session in a hook or a route. Pass the reply too: a session in use is extended, and
 * its new cookie has to reach the browser. Without a reply it is read but never extended.
 * @example
 * app.get('/me', async (request, reply) => {
 *   const session = await getSession(auth, request, reply)
 *   return session?.user ?? reply.code(401).send()
 * })
 */
export async function getSession<O extends AuthOptions>(
  auth: Auth<O>,
  request: Pick<FastifyRequest, 'headers'>,
  reply?: FastifyReply,
): Promise<ServerSession<O>> {
  const canSetCookies = reply !== undefined && !reply.sent
  const headers = fromNodeHeaders(request.headers)
  const { data, cookies } = await readSession<O>(auth, headers, { canSetCookies })
  if (cookies.length > 0) reply?.header('set-cookie', cookies)
  return data
}
