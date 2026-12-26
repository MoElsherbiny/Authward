import { bytesToBase64Url, utf8ToBytes } from '../crypto/encoding'
import { randomBytes } from '../crypto/random'

/** A random value for `state`, `nonce` or a PKCE code verifier: 32 bytes, base64url. */
export function randomToken(): string {
  return bytesToBase64Url(randomBytes(32))
}

/** The PKCE S256 code challenge for a code verifier. */
export async function codeChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', utf8ToBytes(verifier))
  return bytesToBase64Url(new Uint8Array(digest))
}
