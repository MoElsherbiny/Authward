import { bytesToBase64Url } from '../crypto/encoding'
import { randomBytes } from '../crypto/random'
import type { PasswordHasher } from '../password/hasher'
import type { AuthContext } from '../services/context'

const dummyHashes = new WeakMap<PasswordHasher, Promise<string>>()

function dummyHash(hasher: PasswordHasher): Promise<string> {
  let hash = dummyHashes.get(hasher)
  if (!hash) {
    hash = hasher.hash(bytesToBase64Url(randomBytes(24)))
    dummyHashes.set(hasher, hash)
  }
  return hash
}

/**
 * Checks a password against a stored hash. With no hash, for example an unknown
 * email, it still verifies against a dummy hash and returns false, so the response
 * takes the same time and does not reveal whether the account exists.
 */
export async function verifyPassword(
  context: AuthContext,
  passwordHash: string | null | undefined,
  password: string,
): Promise<boolean> {
  const { hasher } = context.resolved.emailAndPassword
  if (!passwordHash) {
    await hasher.verify({ hash: await dummyHash(hasher), password })
    return false
  }
  return hasher.verify({ hash: passwordHash, password })
}

/** Runs a dummy hash, so a request that skips real work takes as long as one that does not. */
export async function spendHashTime(context: AuthContext, password: string): Promise<void> {
  await verifyPassword(context, null, password)
}
