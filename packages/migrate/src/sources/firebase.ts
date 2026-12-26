import { FIREBASE_TAG } from '../hashes/scrypt-formats'
import type { ImportedUser } from '../types'
import {
  banOf,
  fallbackName,
  isTrue,
  linkedAccounts,
  objectOf,
  type Row,
  rowsOf,
  text,
  toDate,
} from './shared'

/** The JSON file `firebase auth:export users.json --format=json` writes. */
export interface FirebaseExport {
  readonly users: readonly Row[]
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/

function hashOf(row: Row): string | null {
  const hash = text(row.passwordHash)
  const salt = text(row.salt)
  if (!hash || !salt || !BASE64.test(hash) || !BASE64.test(salt)) return null
  return `${FIREBASE_TAG}${salt}$${hash}`
}

/**
 * Maps Firebase Authentication users. Their scrypt hashes keep working once you pass the
 * project's hash settings to `legacyPasswords({ firebase })`. Disabled users arrive banned, and a
 * `role` custom claim becomes the role.
 */
export function fromFirebase(data: FirebaseExport): ImportedUser[] {
  return data.users.map((row) => {
    const email = text(row.email)
    const phoneNumber = text(row.phoneNumber)
    return {
      id: String(row.localId),
      email,
      name: text(row.displayName) ?? fallbackName(email, phoneNumber),
      emailVerified: row.emailVerified === true,
      image: text(row.photoUrl) ?? null,
      createdAt: toDate(row.createdAt),
      passwordHash: hashOf(row),
      phoneNumber,
      // Firebase only stores numbers it has checked with a code.
      phoneNumberVerified: phoneNumber !== undefined,
      role: text(objectOf(row.customAttributes).role),
      ban: banOf(isTrue(row.disabled)),
      // The export says who had a second factor, but never holds an authenticator secret.
      ...(rowsOf(row.mfaInfo).length > 0 ? { twoFactor: {} } : {}),
      accounts: linkedAccounts(
        rowsOf(row.providerUserInfo).map((p) => ({ provider: p.providerId, id: p.rawId })),
      ),
    } satisfies ImportedUser
  })
}
