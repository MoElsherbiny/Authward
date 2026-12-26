import {
  type CookieContext,
  cookiesFor,
  hashToken,
  parseCookies,
  serializeCookie,
  verifySignedValue,
} from '@authward/core'
import { pluginCookieName } from '../shared/cookie'

/** The start of every device cookie's name, after the session cookie's prefix. */
const SUFFIX = 'ms_'
/** Characters of the token's hash used in the cookie name. */
const ID_LENGTH = 16

/** A session cookie of this browser, read from a device cookie. */
export interface DeviceCookie {
  readonly name: string
  readonly signed: string
  readonly token: string
}

/** The name of the device cookie for a raw session token. It holds no part of the token. */
export async function deviceCookieName(ctx: CookieContext, token: string): Promise<string> {
  const id = (await hashToken(token)).slice(0, ID_LENGTH)
  return `${pluginCookieName(ctx, SUFFIX)}${id}`
}

/** Every device cookie this request sent with a valid signature, in cookie order. */
export async function readDeviceCookies(ctx: CookieContext, max: number): Promise<DeviceCookie[]> {
  const prefix = pluginCookieName(ctx, SUFFIX)
  const keys = await ctx.context.keyring.hmacKeys('cookie')
  const found: DeviceCookie[] = []
  for (const [name, signed] of parseCookies(ctx.headers.get('cookie'))) {
    if (!name.startsWith(prefix) || found.length >= max) continue
    const token = await verifySignedValue(signed, keys)
    if (token && name === (await deviceCookieName(ctx, token))) found.push({ name, signed, token })
  }
  return found
}

/** A `Set-Cookie` header for a device cookie, with the session cookie's attributes. */
export function deviceCookieHeader(
  ctx: CookieContext,
  name: string,
  signed: string,
  maxAge: number,
): string {
  const { attributes } = cookiesFor(ctx).sessionToken
  return serializeCookie(name, signed, { ...attributes, maxAge })
}

/** The signed session value and its max age, when this response sets the session cookie. */
export function newSessionCookie(
  ctx: CookieContext,
  headers: Headers,
): { signed: string; maxAge: number } | null {
  const name = cookiesFor(ctx).sessionToken.name
  let found: { signed: string; maxAge: number } | null = null
  for (const header of headers.getSetCookie()) {
    const [pair = '', ...parts] = header.split(';')
    const at = pair.indexOf('=')
    if (pair.slice(0, at).trim() !== name) continue
    const age = parts.map((part) => /^\s*max-age=(\d+)/i.exec(part)?.[1]).find(Boolean)
    const signed = pair.slice(at + 1).trim()
    found = signed && age && Number(age) > 0 ? { signed, maxAge: Number(age) } : null
  }
  return found
}
