import type { AdditionalField } from '../domain/customise-schema'
import type { User } from '../domain/models'
import type { PasswordHasher } from '../password/hasher'
import type { LeakCheckOptions } from '../password/leaked'

/** What an email callback receives: the user, a ready link and the raw token. */
export interface EmailLinkData {
  readonly user: User
  /** The full link to put in the email. */
  readonly url: string
  /** The single-use token, for apps that build their own link. */
  readonly token: string
}

/** Why a security notice is sent to the user's current address. */
export type SecurityEvent =
  | 'password-changed'
  | 'password-reset'
  | 'email-change-requested'
  | 'email-changed'
  | 'account-linked'
  | 'account-unlinked'

/** What a security notice callback receives. */
export interface SecurityNotice {
  /** The user, with the address the notice goes to. */
  readonly user: User
  readonly event: SecurityEvent
  /** The new address, for email changes. */
  readonly newEmail?: string
  /** The provider, such as `github`, when an account was linked or unlinked. */
  readonly providerId?: string
}

/** A callback that sends an email. It may return a promise. */
export type EmailCallback<T> = (data: T, request: Request | undefined) => void | Promise<void>

/** Sign-up and sign-in with an email address and a password. */
export interface EmailAndPasswordOptions {
  /** Turns email and password sign-up and sign-in on. */
  readonly enabled: boolean
  /** Stops new sign-ups. Existing users can still sign in. */
  readonly disableSignUp?: boolean
  /**
   * Users must verify their address before they can sign in. Default on when
   * `emailVerification.sendVerificationEmail` is set, off otherwise. While it is off, sign-up
   * answers `USER_ALREADY_EXISTS` for a taken address, so anyone can check whether an address
   * has an account; sign-up's rate limit slows that down but doesn't stop it.
   */
  readonly requireEmailVerification?: boolean
  /** Default 15 Unicode code points for new passwords. At least 8. */
  readonly minPasswordLength?: number
  /** Default 128. At most 256. */
  readonly maxPasswordLength?: number
  /** Signs the user in after sign-up. Default true. Ignored when verification is required. */
  readonly autoSignIn?: boolean
  /** How passwords are hashed. Default scrypt with `logN` 14, `r` 8, `p` 5. */
  readonly password?: PasswordHasher
  /** Sends the password reset link. Without it, password reset is off. */
  readonly sendResetPassword?: EmailCallback<EmailLinkData> | undefined
  /** How long a reset link works, in seconds. Default 30 minutes. */
  readonly resetPasswordTokenExpiresIn?: number
  /** Ends every session of the user after a reset. Default true. */
  readonly revokeSessionsOnPasswordReset?: boolean
  /** Refuses the last N passwords of a user. Default 0 (off). */
  readonly passwordHistory?: number
  /** Refuses passwords found in Have I Been Pwned, using k-anonymity. Default off. */
  readonly checkLeakedPasswords?: boolean | LeakCheckOptions
  /** Refuses passwords that score below this, from 0 to 4. Default 0 (off). */
  readonly minPasswordScore?: number
  /**
   * Refuses the 3,000 most common passwords, with digits or symbols added at either end,
   * and passwords that contain the user's name, email name, the app name or `contextWords`.
   * Default true.
   */
  readonly blockCommonPasswords?: boolean
  /** More words a password may not contain, such as product or company names. */
  readonly contextWords?: readonly string[]
  /** Tells the user's current address about password, email and linked account changes. */
  readonly sendSecurityNotice?: EmailCallback<SecurityNotice> | undefined
  /**
   * Locks an email after repeated wrong passwords, whatever IP address they come from.
   * On by default with 10 failures in 15 minutes and a 15 minute lock. `false` turns it off.
   */
  readonly lockout?: LockoutOptions | false
}

/** Account lockout after failed password sign-ins. */
export interface LockoutOptions {
  /** Wrong passwords allowed before the lock. Default 10, from 3 to 100. */
  readonly maxFailures?: number
  /** How long failures are counted, in seconds. Default 900. */
  readonly window?: number
  /** How long the lock lasts, in seconds. Default 900. */
  readonly duration?: number
}

/** Lockout settings after validation. */
export interface ResolvedLockout {
  readonly maxFailures: number
  readonly window: number
  readonly duration: number
}

/** Email verification links. */
export interface EmailVerificationOptions {
  /** Sends the verification link. Without it, verification emails are off. */
  readonly sendVerificationEmail?: EmailCallback<EmailLinkData> | undefined
  /** Sends the link on sign-up. Default: on when verification is required. */
  readonly sendOnSignUp?: boolean
  /** Sends a new link when an unverified user tries to sign in. Default false. */
  readonly sendOnSignIn?: boolean
  /** Signs the user in once the link is used. Default false. */
  readonly autoSignInAfterVerification?: boolean
  /** How long a link works, in seconds. Default 1 hour. */
  readonly expiresIn?: number
}

/** Account deletion. Off by default. */
export interface DeleteUserOptions {
  /** Turns account deletion on. */
  readonly enabled?: boolean
  /** Sends a confirmation link. Without it, deletion needs the password or a fresh session. */
  readonly sendDeleteAccountVerification?: EmailCallback<EmailLinkData> | undefined
  /** Runs before the user is deleted, for example to remove your app's data. */
  readonly beforeDelete?: (user: User, request: Request | undefined) => void | Promise<void>
  /** Runs once the user's rows are gone, for example to log it or cancel a subscription. */
  readonly afterDelete?: (user: User, request: Request | undefined) => void | Promise<void>
  /**
   * Seconds to keep a deleted account before its data is removed, so the user can sign in and
   * cancel. Run `auth.api.purgeExpired()` on a schedule to remove accounts past it. Off by default.
   */
  readonly gracePeriod?: number | undefined
}

/** What the confirmation sent to the current address carries. */
export interface ChangeEmailConfirmationData extends EmailLinkData {
  /** The address the user asked to move to. */
  readonly newEmail: string
}

/** Lets users change their email address. */
export interface ChangeEmailOptions {
  /** Turns email changes on. */
  readonly enabled?: boolean
  /**
   * Sends a link to the current address first. The change goes ahead only once it is opened,
   * and then the new address is verified as usual. Used when the current email is verified.
   */
  readonly sendChangeEmailConfirmation?: EmailCallback<ChangeEmailConfirmationData> | undefined
}

/** Changes users can make to their own account. */
export interface UserOptions {
  /**
   * Extra fields on the user, such as `{ plan: { type: 'string', defaultValue: 'free' } }`.
   * Sign-up accepts them unless `input` is `false`.
   */
  readonly additionalFields?: Readonly<Record<string, AdditionalField>>
  /** Lets users change their email address. Off by default. */
  readonly changeEmail?: ChangeEmailOptions
  /** Lets users delete their own account. */
  readonly deleteUser?: DeleteUserOptions
}

/** Email and password settings after validation. */
export interface ResolvedEmailAndPassword {
  readonly enabled: boolean
  readonly disableSignUp: boolean
  readonly requireEmailVerification: boolean
  readonly minPasswordLength: number
  readonly maxPasswordLength: number
  readonly autoSignIn: boolean
  readonly hasher: PasswordHasher
  readonly resetPasswordTokenExpiresIn: number
  readonly revokeSessionsOnPasswordReset: boolean
  readonly passwordHistory: number
  readonly leakCheck: LeakCheckOptions | undefined
  readonly minPasswordScore: number
  readonly blockCommonPasswords: boolean
  /** Lowercased words of 4 letters or more. */
  readonly contextWords: readonly string[]
  /** `undefined` when lockout is off. */
  readonly lockout: ResolvedLockout | undefined
}

/** Email verification settings after validation. */
export interface ResolvedEmailVerification {
  readonly sendOnSignUp: boolean
  readonly sendOnSignIn: boolean
  readonly autoSignIn: boolean
  readonly expiresIn: number
}

/** What happens when someone opens a link from an email that changes an account. */
export interface EmailLinkOptions {
  /**
   * When to ask before acting. `auto`, the default, acts at once only in the browser that
   * asked for the link or is signed in as the same user, and shows a confirm page anywhere
   * else. Company mail scanners open every link, so without this they could verify, approve or
   * delete on their own. `always` asks every time. `never` acts whenever the link is opened.
   */
  readonly confirm?: 'auto' | 'always' | 'never'
  /**
   * Your own confirm page: a path or a full URL on a trusted origin. It gets `token`, `action`
   * and `callbackURL` in the query, and posts them back to the auth route once the user agrees.
   * Default a plain built-in page.
   */
  readonly confirmURL?: string
}

/** Email link settings after validation. */
export interface ResolvedEmailLinks {
  readonly confirm: 'auto' | 'always' | 'never'
  readonly confirmURL: string | undefined
}

/** Everything in the resolved options that email and password flows read. */
export interface ResolvedAccountSettings {
  readonly emailLinks: ResolvedEmailLinks
  readonly emailAndPassword: ResolvedEmailAndPassword
  readonly emailVerification: ResolvedEmailVerification
  readonly changeEmailEnabled: boolean
  readonly deleteUserEnabled: boolean
  /** Seconds before a deleted account is removed; 0 removes it at once. */
  readonly deleteGracePeriod: number
}
