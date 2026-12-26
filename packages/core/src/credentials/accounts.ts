import type { Account, User } from '../domain/models'
import type { AuthContext } from '../services/context'
import type { DataStore } from '../storage/data-store'

/** The provider id of email and password accounts. */
export const CREDENTIAL_PROVIDER = 'credential'

type UserRow = User & Record<string, unknown>
type AccountRow = Account & Record<string, unknown>

/** Trims an email and makes it lower case, so `Ada@Example.com ` and `ada@example.com` match. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/**
 * Finds a user by email, after normalizing it. The match is checked again in code, because a
 * database can treat `exámple.com` and `example.com` as equal, as MySQL does by default.
 */
export async function findUserByEmail(store: DataStore, email: string): Promise<UserRow | null> {
  const value = normalizeEmail(email)
  const user = await store.findOne<UserRow>('user', [{ field: 'email', value }])
  return user && normalizeEmail(user.email) === value ? user : null
}

/** Finds a user by id. */
export function findUserById(store: DataStore, id: string): Promise<UserRow | null> {
  return store.findOne<UserRow>('user', [{ field: 'id', value: id }])
}

/** Finds the user's email and password account, if they have one. */
export function findCredentialAccount(
  store: DataStore,
  userId: string,
): Promise<AccountRow | null> {
  return store.findOne<AccountRow>('account', [
    { field: 'userId', value: userId },
    { field: 'providerId', value: CREDENTIAL_PROVIDER },
  ])
}

/** Creates the email and password account for a new user. */
export function createCredentialAccount(
  store: DataStore,
  userId: string,
  passwordHash: string,
): Promise<AccountRow | null> {
  return store.create<AccountRow>('account', {
    userId,
    providerId: CREDENTIAL_PROVIDER,
    accountId: userId,
    passwordHash,
    passwordHistory: null,
  })
}

/** The hashes a new password is compared with: the current one, then older ones. */
export function recentHashes(account: AccountRow | null): string[] {
  if (!account?.passwordHash) return []
  return [account.passwordHash, ...(account.passwordHistory ?? [])]
}

/**
 * Stores a new password hash. When password history is on, the old hash moves to
 * the front of the history, which keeps at most `passwordHistory` hashes.
 */
export async function savePasswordHash(
  context: AuthContext,
  account: AccountRow,
  passwordHash: string,
): Promise<void> {
  const keep = context.resolved.emailAndPassword.passwordHistory
  const passwordHistory = keep > 0 ? recentHashes(account).slice(0, keep) : null
  await context.store.update('account', [{ field: 'id', value: account.id }], {
    passwordHash,
    passwordHistory,
  })
}
