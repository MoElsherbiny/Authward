import type { ImportedUser } from '../types'
import { byUserId, fallbackName, field, linkedAccounts, type Row, text, toDate } from './shared'

/** Rows from Auth.js (NextAuth) `users` and `accounts` tables. */
export interface AuthJsExport {
  readonly users: readonly Row[]
  readonly accounts: readonly Row[]
  /** The column your app added for bcrypt password hashes, if any. Default `password`. */
  readonly passwordField?: string
}

/**
 * Maps Auth.js users. Auth.js stores no passwords itself; a bcrypt column you added is kept, and so
 * is a `role` column.
 */
export function fromAuthJs(data: AuthJsExport): ImportedUser[] {
  const column = data.passwordField ?? 'password'
  const groups = byUserId(data.accounts)
  return data.users.map((row) => {
    const id = String(row.id)
    const email = text(row.email)
    return {
      id,
      email,
      name: text(row.name) ?? fallbackName(email),
      emailVerified: toDate(field(row, 'emailVerified', 'email_verified')) !== undefined,
      image: text(row.image) ?? null,
      createdAt: toDate(field(row, 'createdAt', 'created_at')),
      passwordHash: text(row[column]) ?? null,
      role: text(row.role),
      accounts: linkedAccounts(
        (groups.get(id) ?? []).map((a) => ({
          provider: a.provider,
          id: field(a, 'providerAccountId', 'provider_account_id'),
        })),
      ),
    } satisfies ImportedUser
  })
}
