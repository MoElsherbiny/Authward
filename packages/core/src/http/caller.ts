import type { AuthCookies } from '../cookies/auth-cookies'
import { parseSetCookie } from '../cookies/set-cookie'
import type { AuthContext } from '../services/context'
import { cookiesFor, verifiedBearer } from '../session/session-cookies'
import type { CallInput } from './pipeline'

/** The header a native app sends, with the value `native`. */
export const CLIENT_HEADER = 'x-authward-client'
/** Request header with the flow cookies a native app keeps itself, as `name=value; ...`. */
export const STATE_HEADER = 'x-authward-state'
/** Response header with flow cookies for a native app: JSON `[name, value, maxAge][]`. */
export const SET_STATE_HEADER = 'set-auth-state'

/**
 * True for a call from a native app that holds its own token. Its cookies are never read or
 * set, so the operating system's cookie jar can neither sign it in nor keep a copy of the
 * token. Only with `session.bearer`, which is what lets an app hold a token at all.
 */
export function isNativeCall(headers: Headers, context: AuthContext): boolean {
  return context.resolved.session.bearer && headers.get(CLIENT_HEADER) === 'native'
}

const withCookies = (headers: Headers, cookies: string | null): Headers => {
  const next = new Headers(headers)
  next.delete('cookie')
  if (cookies) next.set('cookie', cookies)
  return next
}

function isSessionCookie(own: AuthCookies, name: string): boolean {
  const msPrefix = own.sessionToken.name.replace(/session_token$/, 'ms_')
  return (
    name === own.sessionToken.name || name === own.sessionData.name || name.startsWith(msPrefix)
  )
}

/** The app's own flow cookies, without any session cookie: the token is the only session. */
function flowCookies(state: string | null, input: CallInput, context: AuthContext): string {
  const own = cookiesFor({ ...input, context, setHeader: () => undefined })
  return (state ?? '')
    .split(';')
    .map((pair) => pair.trim())
    .filter((pair) => {
      const at = pair.indexOf('=')
      return at > 0 && !isSessionCookie(own, pair.slice(0, at).trim())
    })
    .join('; ')
}

const hasOriginEvidence = (headers: Headers): boolean =>
  ['origin', 'referer', 'sec-fetch-site'].some((name) => headers.has(name))

/**
 * Works out whose credentials a call rides on, before anything reads them.
 *
 * - A native app's cookie header is dropped and its flow cookies come from its own header.
 *   Nothing the browser or the device adds by itself is read, so the call can't be forged
 *   and needs no Origin check.
 * - A valid bearer token with nothing that names an origin, such as React Native's `fetch`,
 *   counts on its own: cookies the device added are dropped.
 */
export async function readCaller(input: CallInput, context: AuthContext): Promise<CallInput> {
  const { headers } = input
  if (isNativeCall(headers, context))
    return {
      ...input,
      headers: withCookies(headers, flowCookies(headers.get(STATE_HEADER), input, context)),
      ambient: false,
    }
  if (!headers.has('cookie') || hasOriginEvidence(headers)) return input
  const bearer = await verifiedBearer({ headers, context })
  return bearer === null ? input : { ...input, headers: withCookies(headers, null) }
}

/**
 * Turns the cookies of an answer to a native app into the state header. Session cookies are
 * left out: the token travels in `set-auth-token` only.
 */
export function nativeResponse(
  response: Response,
  request: Request,
  context: AuthContext,
): Response {
  const lines = response.headers.getSetCookie()
  if (lines.length === 0) return response
  const own = cookiesFor({ context, request, headers: request.headers, setHeader: () => undefined })
  const state = lines.flatMap((line) => {
    const cookie = parseSetCookie(line)
    if (!cookie || isSessionCookie(own, cookie.name)) return []
    return [[cookie.name, encodeURIComponent(cookie.value), cookie.options.maxAge ?? null]]
  })
  const headers = new Headers(response.headers)
  headers.delete('set-cookie')
  if (state.length > 0) headers.set(SET_STATE_HEADER, JSON.stringify(state))
  return new Response(response.body, { status: response.status, headers })
}
