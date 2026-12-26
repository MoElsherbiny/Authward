import { BETTER_AUTH_TAG, isBetterAuthHash } from '../hashes/scrypt-formats'
import type { ImportedTwoFactor, ImportedUser } from '../types'
import {
  banOf,
  byUserId,
  fallbackName,
  field,
  isTrue,
  linkedAccounts,
  type Row,
  text,
  toBase32,
  toDate,
} from './shared'

/** Rows from Better Auth's tables, as your database returns them. */
export interface BetterAuthExport {
  readonly users: readonly Row[]
  readonly accounts: readonly Row[]
  /**
   * Rows of the `twoFactor` table with `secret` and `backupCodes` already decrypted, for example
   * with Better Auth's `symmetricDecrypt` and your old secret. Leave it out to have users set
   * their second factor up again.
   */
  readonly twoFactor?: readonly Row[]
  /** Your own columns of the user table to keep, by name. */
  readonly fields?: readonly string[]
}

function hashOf(password: unknown): string | null {
  const hash = text(password)
  if (!hash) return null
  return isBetterAuthHash(hash) ? BETTER_AUTH_TAG + hash : hash
}

function codesOf(value: unknown): string[] | undefined {
  let list = value
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value)
    } catch {
      return undefined
    }
  }
  return Array.isArray(list) ? list.filter((code) => typeof code === 'string') : undefined
}

function factorOf(user: Row, row: Row | undefined): ImportedTwoFactor | undefined {
  if (!isTrue(field(user, 'twoFactorEnabled', 'two_factor_enabled'))) return undefined
  const secret = text(row?.secret)
  // Better Auth makes secrets of 32 letters and digits. Anything else is still encrypted.
  if (!secret || !/^[A-Za-z0-9]{32}$/.test(secret)) return {}
  return {
    // It signs with the text itself, while authenticator apps hold its base32.
    totpSecret: toBase32(secret),
    backupCodes: codesOf(row && field(row, 'backupCodes', 'backup_codes')),
  }
}

/**
 * Maps Better Auth users, with what its admin, username, phone number and two-factor plugins
 * add. Its default scrypt hashes and bcrypt hashes both keep working.
 */
export function fromBetterAuth(data: BetterAuthExport): ImportedUser[] {
  const groups = byUserId(data.accounts)
  const factors = byUserId(data.twoFactor ?? [])
  return data.users.map((row) => {
    const id = String(row.id)
    const accounts = groups.get(id) ?? []
    const credential = accounts.find((a) => field(a, 'providerId', 'provider_id') === 'credential')
    const phoneNumber = text(field(row, 'phoneNumber', 'phone_number'))
    const email = text(row.email)
    return {
      id,
      email,
      name: text(row.name) ?? fallbackName(email, phoneNumber),
      emailVerified: isTrue(field(row, 'emailVerified', 'email_verified')),
      image: text(row.image) ?? null,
      createdAt: toDate(field(row, 'createdAt', 'created_at')),
      passwordHash: hashOf(credential?.password),
      phoneNumber,
      phoneNumberVerified: isTrue(field(row, 'phoneNumberVerified', 'phone_number_verified')),
      username: text(field(row, 'displayUsername', 'display_username')) ?? text(row.username),
      role: text(row.role),
      ban: banOf(
        isTrue(row.banned),
        field(row, 'banReason', 'ban_reason'),
        field(row, 'banExpires', 'ban_expires'),
      ),
      twoFactor: factorOf(row, factors.get(id)?.[0]),
      fields: Object.fromEntries((data.fields ?? []).map((name) => [name, row[name]])),
      accounts: linkedAccounts(
        accounts.map((a) => ({
          provider: field(a, 'providerId', 'provider_id'),
          id: field(a, 'accountId', 'account_id'),
        })),
      ),
    } satisfies ImportedUser
  })
}
