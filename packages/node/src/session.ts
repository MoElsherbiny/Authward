import type { IncomingHttpHeaders } from 'node:http'
import { type Auth, type AuthOptions, type InferSessionData, readSession } from '@authward/core'
import { appendCookies, type CookieTarget } from './handler'
import { fromNodeHeaders } from './headers'

/** The signed-in session and user for an Authward instance, or `null`. */
export type ServerSession<O extends AuthOptions> = InferSessionData<O> | null

/**
 * Reads the session in an Express or `node:http` route. Pass the response too: a session in
 * use is extended, and its new cookie has to reach the browser before you send the body.
 * Without a response the session is read but never extended.
 * @example
 * const session = await getSession(auth, request, response)
 * if (!session) return response.status(401).end()
 */
export async function getSession<O extends AuthOptions>(
  auth: Auth<O>,
  request: { readonly headers: IncomingHttpHeaders },
  response?: CookieTarget & { readonly headersSent?: boolean },
): Promise<ServerSession<O>> {
  const canSetCookies = response !== undefined && response.headersSent !== true
  const headers = fromNodeHeaders(request.headers)
  const { data, cookies } = await readSession<O>(auth, headers, { canSetCookies })
  if (response) appendCookies(response, cookies)
  return data
}
