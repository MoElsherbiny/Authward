import type { ImportedTwoFactor, ImportedUser } from '../types'
import {
  banOf,
  byUserId,
  clearSecret,
  fallbackName,
  isTrue,
  linkedAccounts,
  objectOf,
  type Row,
  text,
  toDate,
} from './shared'

/** Rows from Supabase's `auth.users` and `auth.identities` tables. */
export interface SupabaseExport {
  readonly users: readonly Row[]
  readonly identities?: readonly Row[]
  /** Rows of `auth.mfa_factors`, to keep authenticator apps. */
  readonly mfaFactors?: readonly Row[]
}

/** The user's verified authenticator, or that they had some other second factor. */
function factorOf(rows: readonly Row[]): ImportedTwoFactor | undefined {
  const verified = rows.filter((row) => row.status === 'verified')
  if (verified.length === 0) return undefined
  const totp = verified.find((row) => row.factor_type === 'totp')
  // Projects that encrypt secrets store JSON here, which only their Auth server can read.
  return { totpSecret: clearSecret(totp?.secret) }
}

/** `banned_until` holds a date, long past or empty for users who are not banned. */
function bannedUntil(row: Row): Date | undefined {
  // `infinity` in Postgres: no end date.
  return row.banned_until === 'infinity' ? undefined : toDate(row.banned_until)
}

/** Supabase stores numbers without the plus sign. */
const phoneOf = (value: unknown): string | undefined => {
  const digits = text(value)
  return digits && (digits.startsWith('+') ? digits : `+${digits}`)
}

/** Maps Supabase Auth users. Supabase stores bcrypt hashes, which keep working. */
export function fromSupabase(data: SupabaseExport): ImportedUser[] {
  const groups = byUserId(data.identities ?? [], 'user_id', 'user_id')
  const factors = byUserId(data.mfaFactors ?? [], 'user_id', 'user_id')
  return data.users
    .filter((row) => !isTrue(row.is_anonymous) && !row.deleted_at)
    .map((row) => {
      const id = String(row.id)
      const email = text(row.email)
      const phoneNumber = phoneOf(row.phone)
      const info = objectOf(row.raw_user_meta_data)
      const hash = row.encrypted_password
      return {
        id,
        email,
        name: text(info.full_name) ?? text(info.name) ?? fallbackName(email, phoneNumber),
        emailVerified: toDate(row.email_confirmed_at) !== undefined,
        image: text(info.avatar_url) ?? text(info.picture) ?? null,
        createdAt: toDate(row.created_at),
        passwordHash: text(hash) ?? null,
        phoneNumber,
        phoneNumberVerified: toDate(row.phone_confirmed_at) !== undefined,
        role: text(objectOf(row.raw_app_meta_data).role),
        ban: banOf(
          row.banned_until === 'infinity' || bannedUntil(row) !== undefined,
          undefined,
          bannedUntil(row),
        ),
        twoFactor: factorOf(factors.get(id) ?? []),
        accounts: linkedAccounts(
          (groups.get(id) ?? []).map((i) => ({
            provider: i.provider,
            id: i.provider_id ?? objectOf(i.identity_data).sub,
          })),
        ),
      } satisfies ImportedUser
    })
}
