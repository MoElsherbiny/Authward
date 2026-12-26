import { hashToken } from '../session/token'
import type { DataStore } from '../storage/data-store'

/** Links that change the account of whoever opens them. */
const ACCOUNT_LINKS = ['reset-password', 'delete-user'] as const
/** Links whose subject goes on after the user id. */
const EMAIL_CHANGE_LINKS = ['change-email', 'confirm-email-change'] as const
const CHALLENGE = 'sign-in-challenge:'

/** An email change waiting for a link to be opened. */
export interface EmailChange {
  readonly userId: string
  /** The hash of the address the account had when the change was asked for. */
  readonly from: string
  readonly newEmail: string
}

const shortHash = async (email: string): Promise<string> => (await hashToken(email)).slice(0, 32)

/**
 * The token subject of an email change. It names the current address too, so the link stops
 * working once that address changes. The id is encoded, because custom ids may hold a colon.
 */
export async function emailChangeSubject(
  user: { readonly id: string; readonly email: string },
  newEmail: string,
): Promise<string> {
  return `${encodeURIComponent(user.id)}:${await shortHash(user.email)}:${newEmail}`
}

/** Reads a subject made by {@link emailChangeSubject}. */
export function readEmailChange(subject: string): EmailChange | null {
  const [id = '', from = '', ...rest] = subject.split(':')
  const newEmail = rest.join(':')
  return id && from && newEmail ? { userId: decodeURIComponent(id), from, newEmail } : null
}

/** Whether the account still has the address the change was asked from. */
export async function changeStillApplies(change: EmailChange, email: string): Promise<boolean> {
  return change.from === (await shortHash(email))
}

/**
 * Cancels every link and unfinished sign-in that could still change or open the account. Call
 * it after a password or email change, so nothing an intruder asked for earlier outlives it.
 */
export async function revokeUserTokens(
  store: DataStore,
  userId: string,
  alsoRevoke: readonly string[] = [],
): Promise<void> {
  const identifiers = [...ACCOUNT_LINKS, ...alsoRevoke].map((purpose) => `${purpose}:${userId}`)
  await store.deleteMany('verification', [
    { field: 'identifier', operator: 'in', value: identifiers },
  ])
  for (const purpose of EMAIL_CHANGE_LINKS)
    await store.deleteMany('verification', [
      {
        field: 'identifier',
        operator: 'starts_with',
        value: `${purpose}:${encodeURIComponent(userId)}:`,
      },
    ])
  await revokeChallenges(store, userId)
}

/** Challenge rows read `sign-in-challenge:<failures>:<method>:<userId>`. */
async function revokeChallenges(store: DataStore, userId: string): Promise<void> {
  const rows = await store.findMany<{ id: string; identifier: string }>('verification', {
    where: [
      { field: 'identifier', operator: 'starts_with', value: CHALLENGE },
      { field: 'identifier', operator: 'ends_with', value: `:${userId}` },
    ],
    limit: 100,
  })
  const ids = rows
    .filter((row) => row.identifier.split(':').slice(3).join(':') === userId)
    .map((row) => row.id)
  if (ids.length > 0)
    await store.deleteMany('verification', [{ field: 'id', operator: 'in', value: ids }])
}
