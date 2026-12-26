import {
  type AuthContext,
  base64UrlToBytes,
  bytesToBase64Url,
  timingSafeEqual,
  utf8ToBytes,
} from '@authward/core'

const PURPOSE = 'dashboard-form'

/**
 * The hidden form token for one session: an HMAC of the session id with a key derived
 * from the Authward secret. Another site cannot read it, so it cannot forge a form.
 */
export async function formToken(
  context: Pick<AuthContext, 'keyring'>,
  sessionId: string,
): Promise<string> {
  const key = await context.keyring.hmacKey(PURPOSE)
  const signature = await crypto.subtle.sign('HMAC', key, utf8ToBytes(sessionId))
  return bytesToBase64Url(new Uint8Array(signature))
}

/** Whether a submitted token matches this session, checked in constant time. */
export async function validFormToken(
  context: Pick<AuthContext, 'keyring'>,
  sessionId: string,
  submitted: string | null,
): Promise<boolean> {
  if (!submitted || submitted.length > 128) return false
  const given = base64UrlToBytes(submitted)
  if (!given) return false
  const expected = base64UrlToBytes(await formToken(context, sessionId))
  return expected !== null && timingSafeEqual(given, expected)
}

/**
 * Whether a form post came from the dashboard's own pages: when `baseURL` is configured,
 * the browser's `Origin` must match `baseURL`'s origin; otherwise it falls back to the
 * request URL's origin. Posts without an `Origin` are refused.
 */
export function sameOrigin(request: Request, baseURL: string | undefined): boolean {
  const origin = request.headers.get('origin')
  if (!origin || origin === 'null') return false
  return origin === new URL(baseURL ?? request.url).origin
}
