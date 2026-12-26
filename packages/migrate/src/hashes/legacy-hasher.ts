import { AuthwardError, createScryptHasher, type PasswordHasher } from '@authward/core'
import { bcryptCost, DEFAULT_MAX_COST, isBcrypt, MIN_BCRYPT_COST, verifyBcrypt } from './bcrypt'
import {
  assertValidFirebaseConfig,
  BETTER_AUTH_TAG,
  FIREBASE_TAG,
  type FirebaseHashConfig,
  parseFirebaseHash,
  verifyBetterAuth,
  verifyFirebase,
} from './scrypt-formats'

/** Options for {@link legacyPasswords}. */
export interface LegacyPasswordOptions {
  /** Your hasher for new passwords. Default: Authward's scrypt hasher. */
  readonly current?: PasswordHasher
  /** Needed to check passwords imported from Firebase. */
  readonly firebase?: FirebaseHashConfig
  /**
   * A faster bcrypt check, such as `compare` from `@node-rs/bcrypt` or `Bun.password.verify`.
   * Without it the built-in JavaScript one runs, which works everywhere but uses more CPU.
   */
  readonly bcrypt?: (password: string, hash: string) => boolean | Promise<boolean>
  /** The highest bcrypt cost to check, 4 to 20. Default 14. Each step doubles the work. */
  readonly maxBcryptCost?: number
  /** Checks for hash formats of your own, such as argon2id or PBKDF2, tried in order. */
  readonly verifiers?: readonly LegacyVerifier[]
}

/** A check for one more hash format. */
export interface LegacyVerifier {
  /** Whether a stored hash has this format. */
  readonly matches: (hash: string) => boolean
  readonly verify: (input: {
    readonly hash: string
    readonly password: string
  }) => boolean | Promise<boolean>
}

const isLegacy = (options: LegacyPasswordOptions, hash: string): boolean =>
  isBcrypt(hash) ||
  hash.startsWith(BETTER_AUTH_TAG) ||
  hash.startsWith(FIREBASE_TAG) ||
  (options.verifiers ?? []).some((verifier) => verifier.matches(hash))

function verifyAnyBcrypt(
  { bcrypt, maxBcryptCost = DEFAULT_MAX_COST }: LegacyPasswordOptions,
  hash: string,
  password: string,
): boolean | Promise<boolean> {
  const cost = bcryptCost(hash)
  if (cost < MIN_BCRYPT_COST || cost > maxBcryptCost) return false
  if (!bcrypt) return verifyBcrypt(hash, password, maxBcryptCost)
  return bcrypt(password, hash)
}

async function verifyLegacy(
  options: LegacyPasswordOptions,
  hash: string,
  password: string,
): Promise<boolean> {
  const custom = options.verifiers?.find((verifier) => verifier.matches(hash))
  if (custom) return custom.verify({ hash, password })
  if (isBcrypt(hash)) return verifyAnyBcrypt(options, hash, password)
  if (hash.startsWith(BETTER_AUTH_TAG))
    return verifyBetterAuth(hash.slice(BETTER_AUTH_TAG.length), password)
  if (hash.startsWith(FIREBASE_TAG)) {
    if (!options.firebase) return false
    const parsed = parseFirebaseHash(hash)
    if (!parsed) return false
    return verifyFirebase(options.firebase, parsed.salt, parsed.key, password)
  }
  return false
}

/**
 * A password hasher that also accepts hashes imported from other systems: bcrypt (Supabase,
 * Clerk, Auth0, Auth.js apps), Better Auth's scrypt, Firebase's scrypt and any format in
 * `verifiers`. On the next
 * successful sign-in each one is replaced with a hash from `current`, so imported hashes
 * fade out as users come back.
 * @example
 * emailAndPassword: { enabled: true, password: legacyPasswords({ firebase: env.FIREBASE_HASH }) }
 */
export function legacyPasswords(options: LegacyPasswordOptions = {}): PasswordHasher {
  const cost = options.maxBcryptCost ?? DEFAULT_MAX_COST
  if (!Number.isInteger(cost) || cost < 4 || cost > 20)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'legacyPasswords: maxBcryptCost must be a whole number from 4 to 20.',
    })
  if (options.firebase !== undefined) assertValidFirebaseConfig(options.firebase)
  const current = options.current ?? createScryptHasher()
  return {
    hash: (password) => current.hash(password),
    verify({ hash, password }) {
      return isLegacy(options, hash)
        ? verifyLegacy(options, hash, password)
        : current.verify({ hash, password })
    },
    needsRehash: (hash) => isLegacy(options, hash) || (current.needsRehash?.(hash) ?? false),
  }
}
