import { type CookieContext, hashToken, randomString } from '@authward/core'
import { readSignedCookie, setSignedCookie } from '../shared/cookie'

const COOKIE = 'risk_device'
/** A year, renewed at each sign-in. */
const MAX_AGE = 31_536_000

/**
 * The browser making this request, as a hash of the random id in its signed cookie, or null
 * when it has none. A user agent would not do: anyone can send a common one, and it changes
 * with every browser update.
 */
export async function knownDeviceHash(ctx: CookieContext): Promise<string | null> {
  const id = await readSignedCookie(ctx, COOKIE)
  return id ? hashToken(id) : null
}

/** Marks this browser with a lasting id, or renews the one it has. Returns the id's hash. */
export async function rememberDevice(ctx: CookieContext): Promise<string> {
  const id = (await readSignedCookie(ctx, COOKIE)) ?? randomString(32)
  await setSignedCookie(ctx, COOKIE, id, MAX_AGE)
  return hashToken(id)
}
