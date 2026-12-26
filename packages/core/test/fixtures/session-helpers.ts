import { signValue } from '../../src/cookies/signing'
import type { AuthContext } from '../../src/services/context'

/** The session cookie name for an http baseURL with the default prefix. */
export const SESSION_COOKIE = 'authward.session_token'

/** Creates a user and a session, and returns the cookie header that carries it. */
export async function signedInUser(context: AuthContext, email = 'ada@example.com') {
  const user = await context.store.create<{ id: string }>('user', {
    name: 'Ada',
    email,
    emailVerified: true,
  })
  if (!user) throw new Error('user was not created')
  const created = await context.sessions.create(user.id, { ipAddress: null, userAgent: null })
  const signed = await signValue(created.token, await context.keyring.hmacKey('cookie'))
  return { user, ...created, cookie: `${SESSION_COOKIE}=${signed}` }
}

/** Reads every Set-Cookie header of a response into name and full header pairs. */
export function setCookies(response: Response): Map<string, string> {
  const cookies = new Map<string, string>()
  for (const header of response.headers.getSetCookie()) {
    cookies.set(header.slice(0, header.indexOf('=')), header)
  }
  return cookies
}
