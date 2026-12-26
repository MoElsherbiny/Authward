import { type AuthCookie, type AuthCookies, getAuthCookies } from '../cookies/auth-cookies'
import { parseCookies, serializeCookie } from '../cookies/cookie-header'
import { signValue, verifySignedValue } from '../cookies/signing'
import type { EndpointContext } from '../http/endpoint'

/** The part of an endpoint context the cookie helpers need. */
export type CookieContext = Pick<
  EndpointContext,
  'context' | 'headers' | 'request' | 'setHeader' | 'headersDiscarded'
>

/** Cookie names and attributes for this call. */
export function cookiesFor(ctx: CookieContext): AuthCookies {
  const { context } = ctx
  return getAuthCookies(context.resolved.cookies, context.baseURL, ctx.request, ctx.headers)
}

/**
 * A short-lived cookie for a flow that leaves the site and comes back, such as a sign-in at a
 * provider. It is never `SameSite=Strict`, because the browser would leave it out on the way back.
 * @param suffix the cookie name after the prefix, such as `oauth_state`
 */
export function flowCookie(ctx: CookieContext, suffix: string): AuthCookie {
  const { name, attributes } = cookiesFor(ctx).sessionToken
  return {
    name: name.replace(/session_token$/, suffix),
    attributes: attributes.sameSite === 'Strict' ? { ...attributes, sameSite: 'Lax' } : attributes,
  }
}

/** Reads one cookie from the request. */
export function readCookie(ctx: CookieContext, name: string): string | undefined {
  return parseCookies(ctx.headers.get('cookie')).get(name)
}

/** The header that returns the signed token when `session.bearer` is on. */
export const AUTH_TOKEN_HEADER = 'set-auth-token'
const BEARER = /^Bearer +([A-Za-z0-9_.-]{1,256})$/i

/**
 * The session token in `Authorization: Bearer`, when `session.bearer` is on and its
 * signature is right. Other bearer values, such as API keys, give `null`.
 */
export async function verifiedBearer(
  ctx: Pick<CookieContext, 'context' | 'headers'>,
): Promise<string | null> {
  if (!ctx.context.resolved.session.bearer) return null
  const signed = BEARER.exec(ctx.headers.get('authorization') ?? '')?.[1]
  return signed ? verifySignedValue(signed, await ctx.context.keyring.hmacKeys('cookie')) : null
}

/**
 * Reads the session token from `Authorization: Bearer` when `session.bearer` is on, or else
 * from its signed cookie. The bearer token was sent on purpose, while a cookie may be a
 * leftover the browser or the device added by itself, so a valid bearer token wins.
 * @returns the token, or `null` when it is missing or its signature is wrong
 */
export async function readSessionToken(ctx: CookieContext): Promise<string | null> {
  const bearer = await verifiedBearer(ctx)
  if (bearer !== null) return bearer
  const signed = readCookie(ctx, cookiesFor(ctx).sessionToken.name)
  if (!signed) return null
  return verifySignedValue(signed, await ctx.context.keyring.hmacKeys('cookie'))
}

/** Sets the signed session cookie so it expires with the session. */
export async function setSessionCookie(
  ctx: CookieContext,
  token: string,
  expiresAt: Date,
): Promise<void> {
  const cookie = cookiesFor(ctx).sessionToken
  const value = await signValue(token, await ctx.context.keyring.hmacKey('cookie'))
  const maxAge = (expiresAt.getTime() - ctx.context.now().getTime()) / 1000
  ctx.setHeader('set-cookie', serializeCookie(cookie.name, value, { ...cookie.attributes, maxAge }))
  if (ctx.context.resolved.session.bearer) ctx.setHeader(AUTH_TOKEN_HEADER, value)
}

/** Deletes the session cookie and the cookie cache. */
export function clearSessionCookies(ctx: CookieContext): void {
  const cookies = cookiesFor(ctx)
  for (const cookie of [cookies.sessionToken, cookies.sessionData])
    ctx.setHeader(
      'set-cookie',
      serializeCookie(cookie.name, '', { ...cookie.attributes, maxAge: 0 }),
    )
}
