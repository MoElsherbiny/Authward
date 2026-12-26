import {
  bytesToBase64Url,
  type CookieContext,
  cookiesFor,
  readCookie,
  serializeCookie,
  signValue,
  verifySignedValue,
} from '@authward/core'

const nameFor = (ctx: CookieContext): string =>
  cookiesFor(ctx).sessionToken.name.replace(/session_token$/, 'trusted_device')

/** A new random device token: 32 bytes, base64url. */
export const newDeviceToken = (): string =>
  bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)))

/** The device token from the signed cookie, or null when it is missing or was changed. */
export async function readDeviceToken(ctx: CookieContext): Promise<string | null> {
  const signed = readCookie(ctx, nameFor(ctx))
  if (!signed) return null
  return verifySignedValue(signed, await ctx.context.keyring.hmacKeys('cookie'))
}

/** Sets the signed httpOnly cookie that marks this device as trusted. */
export async function setDeviceCookie(
  ctx: CookieContext,
  token: string,
  maxAge: number,
): Promise<void> {
  const value = await signValue(token, await ctx.context.keyring.hmacKey('cookie'))
  const { attributes } = cookiesFor(ctx).sessionToken
  ctx.setHeader('set-cookie', serializeCookie(nameFor(ctx), value, { ...attributes, maxAge }))
}

/** Deletes the trusted device cookie. */
export function clearDeviceCookie(ctx: CookieContext): void {
  const { attributes } = cookiesFor(ctx).sessionToken
  ctx.setHeader('set-cookie', serializeCookie(nameFor(ctx), '', { ...attributes, maxAge: 0 }))
}
