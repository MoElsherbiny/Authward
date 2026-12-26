import { bytesToBase64Url, timingSafeEqual } from '@authward/core'

const VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/

/** Whether the verifier hashes to the challenge sent at the start (RFC 7636, S256 only). */
export async function checkVerifier(
  verifier: string | undefined,
  challenge: string,
): Promise<boolean> {
  if (!verifier || !VERIFIER.test(verifier)) return false
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  const encoder = new TextEncoder()
  const computed = encoder.encode(bytesToBase64Url(new Uint8Array(digest)))
  return timingSafeEqual(computed, encoder.encode(challenge))
}
