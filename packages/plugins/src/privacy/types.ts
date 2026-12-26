import type { DataStore, User } from '@authward/core'

/** One thing a user can agree to, such as your terms or marketing email. */
export interface ConsentPurpose {
  /** The version of the text the user agrees to, such as `2026-12`. Change it to ask again. */
  readonly version: string
  /** Sign-up is refused without it. Default false. */
  readonly required?: boolean
}

/** Options for {@link privacy}. */
export interface PrivacyOptions {
  /** What users can agree to, keyed by purpose: `{ terms: { version: '2026-12', required: true } }`. */
  readonly consents?: Readonly<Record<string, ConsentPurpose>>
  /** Sign-up routes whose body carries `consent: ['terms', ...]`. Default `['/sign-up/email']`. */
  readonly consentPaths?: readonly string[]
  /**
   * Tables that hold a user id without a foreign key, as `{ model: field }` or
   * `{ model: [field, field] }`, so export and erasure find their rows too. Tables with a
   * foreign key to `user`, and fields a plugin marks as `personal`, are found for you.
   */
  readonly userModels?: Readonly<Record<string, string | readonly string[]>>
  /**
   * Removes the app's own data about a user, inside the transaction that deletes or anonymizes
   * them. Write through `store`, and throw to undo everything. It runs for every deletion.
   */
  readonly onErase?: (data: EraseData) => void | Promise<void>
  /** Clear personal fields from the audit log when a user is deleted. Default true. */
  readonly eraseAuditLog?: boolean
  /**
   * Days without activity after which `runPrivacyRetention` warns a user and then deletes the
   * account. Off by default. Signing in, a session in use, and using an API key or passkey count
   * as activity. Users from before this plugin count from its first run.
   */
  readonly inactiveUserDays?: number
  /** Days between the notice and the deletion, for the user to come back. Default 14. */
  readonly inactiveNoticeDays?: number
  /**
   * Emails a user that their account will be deleted. Needed with `inactiveUserDays`. When it
   * throws, the user is not deleted and the next run tries again. Pass `false` to warn users
   * another way, for example from the `user.inactivity-noticed` event.
   */
  readonly sendInactiveNotice?: ((data: InactiveNotice) => void | Promise<void>) | false
}

/** What `onErase` receives. */
export interface EraseData {
  readonly user: User & Record<string, unknown>
  /** Storage that joins the transaction. */
  readonly store: DataStore
}

/** What `sendInactiveNotice` receives. */
export interface InactiveNotice {
  readonly user: User
  /** The account stays if the user signs in before this time. */
  readonly deleteAt: Date
}

/** A user's answer for one purpose at one time. */
export interface ConsentRecord {
  readonly id: string
  readonly userId: string
  readonly purpose: string
  readonly version: string
  readonly granted: boolean
  readonly ipAddress: string | null
  readonly userAgent: string | null
  readonly createdAt: Date
}

/** Where a user stands on one purpose. */
export interface ConsentState {
  readonly purpose: string
  /** The version the latest answer was for, or `null` with no answer. */
  readonly version: string | null
  readonly granted: boolean
  /** True when the latest answer is a yes to the current version. */
  readonly current: boolean
  readonly at: Date | null
}

/** What `listConsents` answers. */
export interface ConsentSummary {
  readonly consents: readonly ConsentState[]
  /** Required purposes without a yes to the current version: show your consent screen. */
  readonly missing: readonly string[]
}

/** Everything Authward stores about one user, for an access or portability request. */
export interface UserDataExport {
  readonly exportedAt: Date
  readonly user: Readonly<Record<string, unknown>>
  /** Rows from every table that identifies this user, keyed by model. Secrets left out. */
  readonly records: Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>
  /** Models with more rows than one export holds, normally none. */
  readonly truncated: readonly string[]
}

/** How to remove a user: delete everything, or keep a stripped user row for references. */
export type EraseMode = 'delete' | 'anonymize'

/** What `eraseUser` did. */
export interface EraseResult {
  readonly mode: EraseMode
  /** Rows deleted per model. */
  readonly deleted: Readonly<Record<string, number>>
  /** Audit rows whose personal fields were cleared. */
  readonly auditRowsErased: number
}

/** What `runPrivacyRetention` did, or would do with `dryRun`. */
export interface RetentionResult {
  readonly dryRun: boolean
  readonly expiredSessions: number
  readonly expiredVerifications: number
  /** Accounts whose deletion grace period was over. */
  readonly scheduledDeletions: number
  /** Ids of the accounts deleted for inactivity. */
  readonly inactiveUsers: readonly string[]
  /** Ids of the users warned that their account will be deleted. */
  readonly noticedUsers: readonly string[]
  /** Ids of inactive accounts that could not be deleted, for example an only owner's. */
  readonly failedUsers: readonly string[]
  /** True when expired codes are left. Run it again. */
  readonly more: boolean
}

/** Options after defaults. */
export interface ResolvedPrivacy {
  readonly consents: Readonly<Record<string, ConsentPurpose>>
  readonly consentPaths: ReadonlySet<string>
  readonly userModels: Readonly<Record<string, string | readonly string[]>>
  readonly onErase: PrivacyOptions['onErase'] | null
  readonly eraseAuditLog: boolean
  readonly inactiveUserDays: number | null
  readonly inactiveNoticeDays: number
  readonly sendInactiveNotice: ((data: InactiveNotice) => void | Promise<void>) | null
}
