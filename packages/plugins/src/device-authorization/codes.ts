import {
  bytesToBase64Url,
  type HasKeyring,
  hashToken,
  keyedHash,
  keyedHashes,
  randomBytes,
} from '@authward/core'

/** Letters that can't be mixed up with each other or spell words: no vowels, no 0/O or 1/I. */
const ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ'
const USER_CODE_LENGTH = 8

/** A fresh device code: 32 random bytes, sent only to the device. */
export function newDeviceCode(): string {
  return bytesToBase64Url(randomBytes(32))
}

/**
 * A fresh user code such as `WDJB-MJHT`: 8 letters from 20, about 2.5 × 10^10 codes. Each
 * letter comes from one random byte below 240, so every letter is equally likely.
 */
export function newUserCode(): string {
  let code = ''
  while (code.length < USER_CODE_LENGTH) {
    for (const byte of randomBytes(16)) {
      if (byte >= 240 || code.length === USER_CODE_LENGTH) continue
      code += ALPHABET[byte % ALPHABET.length]
    }
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`
}

/** The code as typed, upper-cased with spaces and dashes taken out, or null when it can't be one. */
export function normalizeUserCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '')
  if (code.length !== USER_CODE_LENGTH) return null
  return [...code].every((c) => ALPHABET.includes(c)) ? code : null
}

/** The hash of a device code. It has 256 random bits, so a plain hash can't be reversed. */
export function hashDeviceCode(code: string): Promise<string> {
  return hashToken(code)
}

/**
 * The keyed hash of a user code, after {@link normalizeUserCode}. It is short, so without the
 * key someone with the table could try every code.
 */
export function hashUserCode(context: HasKeyring, normalized: string): Promise<string> {
  return keyedHash(context, 'device-user-code', normalized)
}

/** The hashes a stored user code may have, with this secret and the retired ones. */
export function userCodeHashes(context: HasKeyring, normalized: string): Promise<string[]> {
  return keyedHashes(context, 'device-user-code', normalized)
}
