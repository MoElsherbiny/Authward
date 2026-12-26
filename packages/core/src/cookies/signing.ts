import { base64UrlToBytes, bytesToBase64Url, utf8ToBytes } from '../crypto/encoding'

/** Appends an HMAC-SHA-256 signature: `value.signature`. */
export async function signValue(value: string, key: CryptoKey): Promise<string> {
  const signature = await crypto.subtle.sign('HMAC', key, utf8ToBytes(value))
  return `${value}.${bytesToBase64Url(new Uint8Array(signature))}`
}

/**
 * Checks a signed value in constant time. Pass several keys, newest first, to accept
 * values signed before a secret rotation.
 * @returns the original value, or `null` when the signature is missing or wrong
 */
export async function verifySignedValue(
  signed: string,
  keys: CryptoKey | readonly CryptoKey[],
): Promise<string | null> {
  const index = signed.lastIndexOf('.')
  if (index <= 0) return null
  const value = signed.slice(0, index)
  const encoded = signed.slice(index + 1)
  const signature = base64UrlToBytes(encoded)
  if (signature?.length !== 32) return null
  // One encoding per signature: refuse spare bits that change the text but not the bytes.
  if (bytesToBase64Url(signature) !== encoded) return null
  const data = utf8ToBytes(value)
  for (const key of Array.isArray(keys) ? keys : [keys])
    if (await crypto.subtle.verify('HMAC', key, signature, data)) return value
  return null
}
