import type { AuthContext, DataStore } from '@authward/core'

/** A sign-in method linked to an imported user, such as their Google account. */
export interface ImportedAccount {
  /** The Authward provider id, such as `google` or `github`. */
  readonly providerId: string
  /** The user's id at that provider. */
  readonly accountId: string
}

/** A second factor that moves with the user. */
export interface ImportedTwoFactor {
  /** The authenticator app's secret in base32, decrypted. Leave it out when it can't be exported. */
  readonly totpSecret?: string | undefined
  /** Backup codes in clear text, if the old system has them. */
  readonly backupCodes?: readonly string[] | undefined
}

/** A ban in the old system. */
export interface ImportedBan {
  readonly reason?: string | undefined
  /** When it ends. Without it the ban lasts until someone lifts it. */
  readonly expires?: Date | undefined
}

/** One user in the shape every source is mapped to before import. */
export interface ImportedUser {
  /** The id from the old system. Kept, so foreign keys in your own tables still match. */
  readonly id?: string
  /** Left out for a user who only has a phone number or username. */
  readonly email?: string | undefined
  readonly name: string
  readonly emailVerified: boolean
  readonly image?: string | null
  readonly createdAt?: Date | undefined
  /** A hash {@link legacyPasswords} can check, or none if the user signed in without one. */
  readonly passwordHash?: string | null
  readonly accounts?: readonly ImportedAccount[]
  /** In international form, such as `+15551234567`. Needs the `phoneNumber` plugin. */
  readonly phoneNumber?: string | undefined
  readonly phoneNumberVerified?: boolean | undefined
  /** Needs the `username` plugin. */
  readonly username?: string | undefined
  /** Needs the `admin` plugin. `mapRole` can change it. */
  readonly role?: string | undefined
  /** Needs the `admin` plugin. Without it a banned user is not imported at all. */
  readonly ban?: ImportedBan | undefined
  /** Set for every user who had a second factor, with the secret when the source has it. */
  readonly twoFactor?: ImportedTwoFactor | undefined
  /** Values for your own user fields, by field name. */
  readonly fields?: Readonly<Record<string, unknown>>
}

/** Why a user was not imported. */
export type SkipReason =
  /** The email address is not one. */
  | 'invalid-email'
  /** There is no email address, and no phone number or username this app can store. */
  | 'no-email'
  | 'duplicate-email'
  | 'duplicate-id'
  | 'exists'
  /** Banned, and without the `admin` plugin nothing would stop them signing in. */
  | 'banned'

/** Who a line in the report is about, by what is known of them. */
export interface ImportSubject {
  readonly id?: string | undefined
  readonly email?: string | undefined
  readonly phoneNumber?: string | undefined
}

/** Something the old system held that was not carried over. */
export interface DroppedData extends ImportSubject {
  readonly what:
    | 'password'
    | 'two-factor'
    | 'role'
    | 'phone-number'
    | 'username'
    | 'account'
    | 'field'
  /** Why, in words. Never the value itself. */
  readonly why: string
}

/** What {@link importUsers} did. */
export interface ImportResult {
  /** Users created, or that would be created on a dry run. */
  readonly created: number
  /** Users that were left out, with the reason. */
  readonly skipped: readonly (ImportSubject & { readonly reason: SkipReason })[]
  /** Users whose write failed. Nothing of theirs was saved. */
  readonly failed: readonly (ImportSubject & { readonly error: string })[]
  /** Everything that was not carried over for users who were created. */
  readonly dropped: readonly DroppedData[]
  /** How often each kind of data was dropped, such as `{ 'two-factor': 12 }`. */
  readonly droppedCounts: Readonly<Partial<Record<DroppedData['what'], number>>>
  /** Users imported without a password, who sign in by a linked account or a reset. */
  readonly withoutPassword: number
  /** Users with no password, linked account or phone sign-in: they need a reset or magic link. */
  readonly withoutSignInMethod: readonly ImportSubject[]
  /** Providers users are linked to that this app has not set up, so those links don't work yet. */
  readonly missingProviders: readonly string[]
}

/** How far an import is. */
export interface ImportProgress {
  readonly done: number
  readonly total: number
}

/** What an `importTwoFactor` function gets: the user row exists, in the same transaction. */
export interface TwoFactorTarget {
  readonly context: AuthContext
  readonly store: DataStore
  readonly userId: string
}

/** Options for {@link importUsers}. */
export interface ImportOptions {
  /** Check everything and count what would happen, writing nothing. Default false. */
  readonly dryRun?: boolean
  /** Turns an old role into yours. Return `null` to import the user without a role. */
  readonly mapRole?: (role: string) => string | null
  /**
   * Stores a second factor: pass `importTwoFactor` from `@authward/plugins`. Return `false` when
   * the secret can't be used. Without it, users who had a second factor are listed as dropped.
   */
  readonly importTwoFactor?: (
    target: TwoFactorTarget,
    data: { readonly secret: string; readonly backupCodes?: readonly string[] | undefined },
  ) => Promise<boolean>
  /**
   * Keeps password hashes for users whose second factor could not be carried over. Default false:
   * their password is also dropped so 2FA accounts are never silently downgraded to password-only.
   */
  readonly allowTwoFactorDowngrade?: boolean | undefined
  /** Accepts more password hashes: the ones your `legacyPasswords({ verifiers })` can check. */
  readonly acceptHash?: (hash: string) => boolean
  /** The highest bcrypt cost to accept. Use the value `legacyPasswords` has. Default 14. */
  readonly maxBcryptCost?: number
  /**
   * An address for a user without one, which Authward needs. It must never reach a real inbox.
   * Default a random one at `no-email.invalid`.
   */
  readonly placeholderEmail?: (user: ImportedUser) => string
  /** Users written at the same time, 1 to 50. Default 5. */
  readonly concurrency?: number
  /** Called as users are done, for a progress bar. */
  readonly onProgress?: (progress: ImportProgress) => void
}
