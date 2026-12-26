import { hashToken, timingSafeEqual } from '@authward/core'

/** The most seconds a replaced secret may keep working: a week. */
export const MAX_OVERLAP: number = 7 * 86_400
// Compared when there is no secret, so every failure takes the same time.
const DECOY_HASH = '0'.repeat(64)

/** The secret of a stored client, and the one it replaced while that is still accepted. */
export interface StoredSecret {
  readonly secretHash: string | null
  readonly previousSecretHash?: string | null
  readonly previousSecretExpiresAt?: Date | null
}

/**
 * Whether the secret is the client's, or the one it replaced while that still counts. Every
 * hash is compared in constant time, also when the client is unknown.
 */
export async function secretMatches(
  client: StoredSecret | null,
  secret: string,
  now: Date,
): Promise<boolean> {
  const encoder = new TextEncoder()
  const given = encoder.encode(await hashToken(secret))
  const until = client?.previousSecretExpiresAt
  const current = client?.secretHash ?? null
  const older = until && until > now ? (client?.previousSecretHash ?? null) : null
  const isCurrent = timingSafeEqual(given, encoder.encode(current ?? DECOY_HASH))
  const isOlder = timingSafeEqual(given, encoder.encode(older ?? DECOY_HASH))
  return (current !== null && isCurrent) || (older !== null && isOlder)
}

/** The columns to change when a client gets a new secret and the old one may live on. */
export function replaceSecret(
  client: StoredSecret,
  hash: string,
  overlap: number,
  now: Date,
): StoredSecret {
  const keeps = overlap > 0
  return {
    secretHash: hash,
    previousSecretHash: keeps ? client.secretHash : null,
    previousSecretExpiresAt: keeps ? new Date(now.getTime() + overlap * 1000) : null,
  }
}
