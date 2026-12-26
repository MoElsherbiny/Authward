import {
  type Auth,
  type AuthOptions,
  addSessionCookies,
  type InferSessionData,
  readSession,
} from '@authward/core'
import { type CookieStore, setCookieLines } from './cookies'

/** The signed-in session and user for an Authward instance, or `null`. */
export type ServerSession<O extends AuthOptions> = InferSessionData<O> | null

/**
 * Reads the session in a Server Component, Server Action or route handler. Pass the incoming
 * headers, for example `await headers()` from `next/headers`.
 *
 * Server Components can't set cookies, so the session is not extended there. Pass the cookie
 * store in a Server Action or a route handler, or use {@link extendSession} in the proxy.
 * @example
 * const session = await getSession(auth, await headers())
 * if (!session) redirect('/sign-in')
 */
export async function getSession<O extends AuthOptions>(
  auth: Auth<O>,
  headers: HeadersInit,
  store?: CookieStore,
): Promise<ServerSession<O>> {
  const read = await readSession<O>(auth, headers, { canSetCookies: store !== undefined })
  if (store) setCookieLines(store, read.cookies)
  return read.data
}

/**
 * Keeps active users signed in from Next.js's proxy: extends the session when it is due and adds
 * the new cookie to the response. The client's own `/get-session` call does the same, so this is
 * for apps that render everything on the server.
 * @example
 * export const proxy = (request: NextRequest) =>
 *   extendSession(auth, request, NextResponse.next())
 */
export async function extendSession<R extends Response, O extends AuthOptions>(
  auth: Auth<O>,
  request: Request,
  response: R,
): Promise<R> {
  const { cookies } = await readSession<O>(auth, request.headers)
  return addSessionCookies(response, cookies) as R
}
