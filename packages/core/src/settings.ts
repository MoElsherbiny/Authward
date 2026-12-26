/** The options of `createAuth` and what they become. Re-exported from the package root. */

export type {
  ChangeEmailConfirmationData,
  ChangeEmailOptions,
  DeleteUserOptions,
  EmailAndPasswordOptions,
  EmailCallback,
  EmailLinkData,
  EmailLinkOptions,
  EmailVerificationOptions,
  LockoutOptions,
  ResolvedAccountSettings,
  ResolvedEmailAndPassword,
  ResolvedEmailLinks,
  ResolvedEmailVerification,
  ResolvedLockout,
  SecurityEvent,
  SecurityNotice,
  UserOptions,
} from './options/email-password-types'
export type {
  CookieOptions,
  CrossSiteCookieOptions,
  RequestOptions,
  ResolvedCookieOptions,
  ResolvedSessionOptions,
  ResolvedSessionSettings,
  SessionExtender,
  SessionOptions,
} from './options/session-types'
export type { AdvancedOptions, AuthOptions, ResolvedOptions } from './options/types'
export type {
  AllowedBaseURLs,
  BaseURLResolver,
  OriginInput,
  ResolvedUrls,
  TrustedOriginsResolver,
} from './options/url-types'
