import { parseCookies } from '../cookies/cookie-header'
import { parseSetCookie } from '../cookies/set-cookie'
import { AUTH_TOKEN_HEADER } from '../session/session-cookies'

const BEARER = /^Bearer +(\S+)$/i

/** The token inside a signed value, so a renewal still matches after a secret rotation. */
const tokenOf = (signed: string): string => signed.slice(0, Math.max(0, signed.lastIndexOf('.')))

/**
 * The headers a failed call may still send. Cookies it deleted are safe to deliver, and so is
 * the same session with a later expiry. Any other cookie, such as the new session of a sign-in
 * that then failed, is left out, so an error never signs anybody in.
 */
export function headersForError(request: Headers, set: Headers): Headers {
  const headers = new Headers()
  const sent = parseCookies(request.get('cookie'))
  for (const line of set.getSetCookie()) {
    const cookie = parseSetCookie(line)
    if (!cookie) continue
    const token = tokenOf(cookie.value)
    const renewed = token !== '' && token === tokenOf(sent.get(cookie.name) ?? '')
    if (cookie.options.maxAge === 0 || renewed) headers.append('set-cookie', line)
  }
  const bearer = set.get(AUTH_TOKEN_HEADER)
  const known = BEARER.exec(request.get('authorization') ?? '')?.[1]
  if (bearer && known && tokenOf(bearer) === tokenOf(known)) headers.set(AUTH_TOKEN_HEADER, bearer)
  return headers
}
