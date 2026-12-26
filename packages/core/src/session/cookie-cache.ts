import { serializeCookie } from '../cookies/cookie-header'
import { signValue, verifySignedValue } from '../cookies/signing'
import { base64UrlToBytes, bytesToBase64Url, bytesToUtf8, utf8ToBytes } from '../crypto/encoding'
import { reviveDates } from '../domain/public-record'
import { type CookieContext, cookiesFor, readCookie } from './session-cookies'
import type { SessionData } from './session-data'

// Browsers drop cookies over 4096 bytes; leave room for the name and attributes.
const MAX_COOKIE_VALUE = 3800

interface CachePayload {
  readonly data: SessionData
  /** The token hash, so a cache cookie only works with its own session cookie. */
  readonly tokenHash: string
  /** When this copy stops being trusted, in milliseconds. */
  readonly until: number
}

/**
 * Stores a signed copy of the session in a cookie for `cookieCache.maxAge` seconds.
 * Skipped when the copy would be too large for a cookie.
 */
export async function setCookieCache(
  ctx: CookieContext,
  data: SessionData,
  tokenHash: string,
): Promise<void> {
  const { context } = ctx
  const maxAge = context.resolved.session.cookieCache.maxAge
  const payload: CachePayload = {
    data,
    tokenHash,
    until: context.now().getTime() + maxAge * 1000,
  }
  const encoded = bytesToBase64Url(utf8ToBytes(JSON.stringify(payload)))
  const value = await signValue(encoded, await context.keyring.hmacKey('cookie-cache'))
  if (value.length > MAX_COOKIE_VALUE) {
    context.logger.debug('Session too large for the cookie cache; skipped.')
    return
  }
  const cookie = cookiesFor(ctx).sessionData
  ctx.setHeader('set-cookie', serializeCookie(cookie.name, value, { ...cookie.attributes, maxAge }))
}

/**
 * Drops the cached copy after a call that may have changed the user or session, so the next
 * read comes from the database. Without it, the copy written while checking who is signed in
 * would keep showing the old values until it runs out.
 */
export function expireCookieCache(ctx: CookieContext, written: Headers): void {
  if (!ctx.context.resolved.session.cookieCache.enabled) return
  const { name, attributes } = cookiesFor(ctx).sessionData
  const sent = readCookie(ctx, name) !== undefined
  const set = written.getSetCookie().some((cookie) => cookie.startsWith(`${name}=`))
  if (sent || set)
    ctx.setHeader('set-cookie', serializeCookie(name, '', { ...attributes, maxAge: 0 }))
}

/**
 * Reads the cookie cache when it is signed, unexpired and made for this session token.
 * @returns the cached session, or `null`
 */
export async function readCookieCache(
  ctx: CookieContext,
  tokenHash: string,
): Promise<SessionData | null> {
  const { context } = ctx
  const signed = readCookie(ctx, cookiesFor(ctx).sessionData.name)
  if (!signed) return null
  const encoded = await verifySignedValue(signed, await context.keyring.hmacKeys('cookie-cache'))
  const bytes = encoded ? base64UrlToBytes(encoded) : null
  if (!bytes) return null
  const payload = JSON.parse(bytesToUtf8(bytes)) as CachePayload
  if (payload.tokenHash !== tokenHash || payload.until <= context.now().getTime()) return null
  const { session, user } = context.schema
  if (!session || !user) return null
  return {
    session: reviveDates(session, payload.data.session),
    user: reviveDates(user, payload.data.user),
  } as SessionData
}
