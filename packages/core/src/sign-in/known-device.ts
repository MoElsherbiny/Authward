import { serializeCookie } from '../cookies/cookie-header'
import { signValue, verifySignedValue } from '../cookies/signing'
import { base64UrlToBytes, bytesToBase64Url, bytesToUtf8, utf8ToBytes } from '../crypto/encoding'
import { randomString } from '../crypto/random'
import { keyedHash, keyedHashes } from '../crypto/sealed'
import { type CookieContext, flowCookie, readCookie } from '../session/session-cookies'

const PURPOSE = 'known-device'
const YEAR = 365 * 24 * 60 * 60
const MAX_ACCOUNTS = 5

interface Device {
  /** A random id, so each device has its own count of tries. */
  readonly id: string
  /** Keyed hashes of the identifiers that signed in here, newest first. */
  readonly accounts: readonly string[]
}

const clean = (identifier: string): string => identifier.trim().toLowerCase()

async function readDevice(ctx: CookieContext): Promise<Device | null> {
  const signed = readCookie(ctx, flowCookie(ctx, 'known_device').name)
  if (!signed) return null
  const encoded = await verifySignedValue(signed, await ctx.context.keyring.hmacKeys(PURPOSE))
  const bytes = encoded ? base64UrlToBytes(encoded) : null
  return bytes ? (JSON.parse(bytesToUtf8(bytes)) as Device) : null
}

/**
 * The id of this device when someone already signed in here with this identifier. Its password
 * tries are counted on their own, so a stranger who locks the account can't lock out the owner.
 */
export async function knownDevice(
  ctx: CookieContext,
  identifier: string,
): Promise<string | undefined> {
  const device = await readDevice(ctx)
  if (!device) return undefined
  const hashes = await keyedHashes(ctx.context, PURPOSE, clean(identifier))
  return device.accounts.some((account) => hashes.includes(account)) ? device.id : undefined
}

/** Remembers, in a signed cookie, that this identifier signed in with its password here. */
export async function rememberDevice(ctx: CookieContext, identifier: string): Promise<void> {
  if (!ctx.context.resolved.emailAndPassword.lockout) return
  const old = await readDevice(ctx)
  const account = await keyedHash(ctx.context, PURPOSE, clean(identifier))
  const others = (old?.accounts ?? []).filter((item) => item !== account)
  const device: Device = {
    id: old?.id ?? randomString(16),
    accounts: [account, ...others].slice(0, MAX_ACCOUNTS),
  }
  const { name, attributes } = flowCookie(ctx, 'known_device')
  const encoded = bytesToBase64Url(utf8ToBytes(JSON.stringify(device)))
  const value = await signValue(encoded, await ctx.context.keyring.hmacKey(PURPOSE))
  ctx.setHeader('set-cookie', serializeCookie(name, value, { ...attributes, maxAge: YEAR }))
}
