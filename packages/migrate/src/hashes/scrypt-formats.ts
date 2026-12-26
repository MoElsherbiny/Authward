import { AuthwardError, base64UrlToBytes, scrypt, timingSafeEqual } from '@authward/core'

const STANDARD_BASE64 = /^[A-Za-z0-9+/]*={0,2}$/
const AUTHWARD_SCRYPT = /^\$scrypt\$ln=(\d{1,2}),r=(\d{1,2}),p=(\d{1,2})\$([\w-]+)\$([\w-]+)$/
const MAX_SCRYPT_MEMORY = 256 * 1024 * 1024

/** Standard base64, as Firebase exports it. */
const base64ToBytes = (text: string): Uint8Array<ArrayBuffer> | null => {
  if (typeof text !== 'string' || !STANDARD_BASE64.test(text)) return null
  if (text.length > 0 && text.replace(/=+$/, '') === '') return null
  return base64UrlToBytes(text.replace(/\+/g, '-').replace(/\//g, '_'))
}

/** Tag for Better Auth hashes after import: `$ba-scrypt$<salt hex>:<key hex>`. */
export const BETTER_AUTH_TAG = '$ba-scrypt$'
/** Tag for Firebase hashes after import: `$firebase-scrypt$<salt>$<hash>`, both base64. */
export const FIREBASE_TAG = '$firebase-scrypt$'

const BETTER_AUTH = /^([0-9a-f]{32}):([0-9a-f]{128})$/

/** True for a well-formed Authward `$scrypt$` PHC hash within memory limits. */
export function isAuthwardScryptHash(hash: string): boolean {
  const match = AUTHWARD_SCRYPT.exec(hash)
  if (!match) return false
  const [, ln, rText, pText, salt, key] = match
  const logN = Number(ln)
  const r = Number(rText)
  const p = Number(pText)
  if (logN < 1 || logN > 20 || r < 1 || r > 32 || p < 1 || p > 16) return false
  if (128 * r * 2 ** logN + 128 * r * p > MAX_SCRYPT_MEMORY) return false
  const saltBytes = base64UrlToBytes(salt ?? '')
  const keyBytes = base64UrlToBytes(key ?? '')
  return saltBytes !== null && saltBytes.length > 0 && keyBytes !== null && keyBytes.length >= 16
}

/** True for a Better Auth password hash as its `account.password` column holds it. */
export function isBetterAuthHash(hash: string): boolean {
  return BETTER_AUTH.test(hash)
}

/** Splits a `$firebase-scrypt$<salt>$<hash>` string into two non-empty valid base64 segments. */
export function parseFirebaseHash(
  hash: string,
): { readonly salt: string; readonly key: string } | null {
  if (!hash.startsWith(FIREBASE_TAG)) return null
  const parts = hash.slice(FIREBASE_TAG.length).split('$')
  if (parts.length !== 2) return null
  const [salt = '', key = ''] = parts
  if (salt.length === 0 || key.length === 0) return null
  const saltBytes = base64ToBytes(salt)
  const keyBytes = base64ToBytes(key)
  if (!saltBytes || !keyBytes || saltBytes.length === 0 || keyBytes.length === 0) return null
  return { salt, key }
}

/**
 * Checks a Better Auth hash: scrypt with N 16384, r 16, p 1 and a 64-byte key, salted with
 * the salt's hex text, as `@better-auth/utils` does.
 */
export async function verifyBetterAuth(hash: string, password: string): Promise<boolean> {
  const match = BETTER_AUTH.exec(hash)
  if (!match) return false
  const [, salt = '', expected = ''] = match
  const key = await scrypt(password.normalize('NFKC'), new TextEncoder().encode(salt), {
    N: 16_384,
    r: 16,
    p: 1,
    dkLen: 64,
  })
  const actual = Array.from(key, (byte) => byte.toString(16).padStart(2, '0')).join('')
  const encoder = new TextEncoder()
  return timingSafeEqual(encoder.encode(actual), encoder.encode(expected))
}

/** The hash settings from the Firebase console: Authentication, Users, Password hash parameters. */
export interface FirebaseHashConfig {
  /** `base64_signer_key`. Keep it secret, like a password. */
  readonly signerKey: string
  /** `base64_salt_separator`. */
  readonly saltSeparator: string
  readonly rounds: number
  readonly memCost: number
}

const validFirebaseBounds = (config: FirebaseHashConfig): boolean =>
  Number.isInteger(config.memCost) &&
  config.memCost >= 1 &&
  config.memCost <= 16 &&
  Number.isInteger(config.rounds) &&
  config.rounds >= 1 &&
  config.rounds <= 16

/** Validates Firebase scrypt parameters eagerly so misconfiguration fails on startup. */
export function assertValidFirebaseConfig(config: FirebaseHashConfig): void {
  const signer = base64ToBytes(config.signerKey)
  const separator = base64ToBytes(config.saltSeparator)
  if (!signer || signer.length === 0)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'legacyPasswords: firebase.signerKey must be non-empty valid base64.',
    })
  if (!separator)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'legacyPasswords: firebase.saltSeparator must be valid base64.',
    })
  if (!validFirebaseBounds(config))
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'legacyPasswords: firebase.memCost and rounds must be whole numbers from 1 to 16.',
    })
}

/**
 * Checks a Firebase hash: scrypt over the salt and separator, then AES-256-CTR of the
 * signer key with the first 32 bytes of the result as key and a zero IV.
 */
export async function verifyFirebase(
  config: FirebaseHashConfig,
  saltB64: string,
  hashB64: string,
  password: string,
): Promise<boolean> {
  if (!validFirebaseBounds(config)) return false
  const salt = base64ToBytes(saltB64)
  const separator = base64ToBytes(config.saltSeparator)
  const signer = base64ToBytes(config.signerKey)
  const expected = base64ToBytes(hashB64)
  if (!salt || !separator || !signer || !expected) return false
  if (
    salt.length === 0 ||
    signer.length === 0 ||
    expected.length === 0 ||
    expected.length !== signer.length
  )
    return false
  const joined = new Uint8Array(salt.length + separator.length)
  joined.set(salt)
  joined.set(separator, salt.length)
  const derived = await scrypt(password, joined, {
    N: 2 ** config.memCost,
    r: config.rounds,
    p: 1,
    dkLen: 64,
  })
  const key = await crypto.subtle.importKey('raw', derived.slice(0, 32), 'AES-CTR', false, [
    'encrypt',
  ])
  const counter = new Uint8Array(16)
  const actual = await crypto.subtle.encrypt({ name: 'AES-CTR', counter, length: 128 }, key, signer)
  return timingSafeEqual(new Uint8Array(actual), expected)
}
