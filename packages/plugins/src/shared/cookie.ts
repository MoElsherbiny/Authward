import {
  type CookieContext,
  cookiesFor,
  readCookie,
  serializeCookie,
  signValue,
  verifySignedValue,
} from '@authward/core'

/** The name of a plugin cookie, next to the session cookie: `authward.<suffix>`. */
export const pluginCookieName = (ctx: CookieContext, suffix: string): string =>
  cookiesFor(ctx).sessionToken.name.replace(/session_token$/, suffix)

/** Reads a signed plugin cookie. Returns null when it is missing or was changed. */
export async function readSignedCookie(ctx: CookieContext, suffix: string): Promise<string | null> {
  const signed = readCookie(ctx, pluginCookieName(ctx, suffix))
  if (!signed) return null
  return verifySignedValue(signed, await ctx.context.keyring.hmacKeys('cookie'))
}

/** Sets a signed httpOnly plugin cookie with the session cookie's attributes. */
export async function setSignedCookie(
  ctx: CookieContext,
  suffix: string,
  value: string,
  maxAge: number,
): Promise<void> {
  const signed = await signValue(value, await ctx.context.keyring.hmacKey('cookie'))
  const { attributes } = cookiesFor(ctx).sessionToken
  ctx.setHeader(
    'set-cookie',
    serializeCookie(pluginCookieName(ctx, suffix), signed, { ...attributes, maxAge }),
  )
}

/** Deletes a plugin cookie. */
export function clearPluginCookie(ctx: CookieContext, suffix: string): void {
  const { attributes } = cookiesFor(ctx).sessionToken
  ctx.setHeader(
    'set-cookie',
    serializeCookie(pluginCookieName(ctx, suffix), '', { ...attributes, maxAge: 0 }),
  )
}
