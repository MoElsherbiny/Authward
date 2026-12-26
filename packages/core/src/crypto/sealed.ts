import { base64UrlToBytes, bytesToBase64Url, bytesToUtf8, utf8ToBytes } from './encoding'
import type { Keyring } from './keyring'

/** Anything that holds a keyring, such as the auth context. */
export interface HasKeyring {
  readonly keyring: Keyring
}

const IV_BYTES = 12

/** Encrypts a value with AES-GCM under a key derived for one purpose. */
export async function seal(context: HasKeyring, purpose: string, value: string): Promise<string> {
  const key = await context.keyring.aesKey(purpose)
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8ToBytes(value))
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(data))}`
}

/** A decrypted value, and whether it was sealed with a retired secret. */
export interface OpenedValue {
  readonly value: string
  /** True when only a secret in `previousSecrets` opened it. Seal it again and save it. */
  readonly stale: boolean
}

/**
 * Decrypts a value from {@link seal}, with the current secret or a retired one.
 * Returns null when it was changed or no key fits.
 */
export async function unseal(
  context: HasKeyring,
  purpose: string,
  sealed: string,
): Promise<string | null> {
  return (await openSealed(context, purpose, sealed))?.value ?? null
}

/** Like {@link unseal}, but also says whether the value still depends on a retired secret. */
export async function openSealed(
  context: HasKeyring,
  purpose: string,
  sealed: string,
): Promise<OpenedValue | null> {
  const parts = sealed.split('.')
  if (parts.length !== 2) return null
  const [ivText, dataText] = parts
  const iv = ivText ? base64UrlToBytes(ivText) : null
  const data = dataText ? base64UrlToBytes(dataText) : null
  if (
    !iv ||
    iv.length !== IV_BYTES ||
    !data ||
    bytesToBase64Url(iv) !== ivText ||
    bytesToBase64Url(data) !== dataText
  )
    return null
  for (const [index, key] of (await context.keyring.aesKeys(purpose)).entries()) {
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data)
      return { value: bytesToUtf8(new Uint8Array(plain)), stale: index > 0 }
    } catch {
      // Not this key: try the next one.
    }
  }
  return null
}

/** An HMAC of a short secret such as a 6-digit code, so a leaked table can't be brute-forced offline. */
export async function keyedHash(
  context: HasKeyring,
  purpose: string,
  value: string,
): Promise<string> {
  const key = await context.keyring.hmacKey(purpose)
  const mac = await crypto.subtle.sign('HMAC', key, utf8ToBytes(value))
  return bytesToBase64Url(new Uint8Array(mac))
}

/**
 * {@link keyedHash} under the current secret and every retired one, newest first. Use it
 * to check long-lived hashes, such as backup codes, so they survive a secret rotation.
 */
export async function keyedHashes(
  context: HasKeyring,
  purpose: string,
  value: string,
): Promise<string[]> {
  const data = utf8ToBytes(value)
  const keys = await context.keyring.hmacKeys(purpose)
  const macs = await Promise.all(keys.map((key) => crypto.subtle.sign('HMAC', key, data)))
  return macs.map((mac) => bytesToBase64Url(new Uint8Array(mac)))
}
