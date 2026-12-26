import { bytesToBase64Url, bytesToHex, utf8ToBytes } from '../crypto/encoding'
import { randomBytes } from '../crypto/random'

/** Session tokens carry 256 bits of randomness. */
export const SESSION_TOKEN_BYTES = 32

/** Makes a new session token: 32 random bytes as URL-safe base64. */
export function createSessionToken(): string {
  return bytesToBase64Url(randomBytes(SESSION_TOKEN_BYTES))
}

/**
 * Hashes a token with SHA-256. Only the hash is stored, so a copy of the session
 * table cannot be used to sign in. No salt is needed: tokens are already random.
 */
export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', utf8ToBytes(token))
  return bytesToHex(new Uint8Array(digest))
}
