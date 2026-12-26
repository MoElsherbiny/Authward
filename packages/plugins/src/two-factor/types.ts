import type { User } from '@authward/core'

/** The ways a user can pass a two-factor challenge. */
export type TwoFactorMethod = 'totp' | 'email-otp' | 'sms' | 'backup-code'

/** The methods {@link TwoFactorOptions.method} can put first. */
export type PreferredMethod = 'totp' | 'email-otp' | 'sms'

/** What `otp.sendCode` receives. */
export interface SendCodeData {
  readonly user: User
  readonly email: string
  readonly code: string
  /** Seconds the code works. */
  readonly expiresIn: number
}

/** What `sms.sendCode` receives. */
export interface SendSmsData {
  readonly user: User
  /** The user's verified number, in E.164 form. */
  readonly phoneNumber: string
  readonly code: string
  /** Seconds the code works. */
  readonly expiresIn: number
}

/** Step-up checks: routes that need a fresh second factor even inside a session. */
export interface StepUpOptions {
  /**
   * Routes that ask for the second factor again, whatever their method: exact paths, or
   * prefixes such as `/organization/*`. Replaces the default: every endpoint marked `stepUp`,
   * such as changing the email or password, API keys, passkeys and phone numbers. A path that
   * matches no endpoint is refused at start-up. To keep the default, use `extraPaths`.
   */
  readonly paths?: readonly string[]
  /** Routes to add to the default, or to `paths`. Written the same way. */
  readonly extraPaths?: readonly string[]
  /** Seconds a step-up lasts. Default 600. */
  readonly maxAge?: number
}

/** Options for {@link twoFactor}. */
export interface TwoFactorOptions {
  /**
   * The method to offer first. `totp` asks for an authenticator app code once the user
   * has set one up, `email-otp` sends a code by email and `sms` texts one to the user's
   * verified phone number. Default `totp`.
   */
  readonly method?: PreferredMethod
  /** The name authenticator apps show. Default `appName`, or `Authward`. */
  readonly issuer?: string
  /** Authenticator app codes. */
  readonly totp?: {
    readonly digits?: 6 | 8
    readonly period?: number
  }
  /** Email codes. Leave `sendCode` out to turn email codes off. */
  readonly otp?: {
    readonly length?: number
    /** Seconds a code works. Default 300. */
    readonly expiresIn?: number
    readonly sendCode?: (data: SendCodeData) => void | Promise<void>
  }
  /**
   * Text message codes, sent to the number the phone number plugin verified. Leave
   * `sendCode` out to turn them off. They share `otp.length` and `otp.expiresIn`.
   */
  readonly sms?: {
    readonly sendCode?: (data: SendSmsData) => void | Promise<void>
  }
  /** Ask for the second factor again before sensitive routes. Off unless set. */
  readonly stepUp?: StepUpOptions | boolean
  /** One-time backup codes. */
  readonly backupCodes?: {
    /** How many to make. Default 10. */
    readonly amount?: number
  }
}

/** Step-up settings with defaults filled in. */
export interface ResolvedStepUp {
  /** The app's own list, or null for every endpoint marked `stepUp`. */
  readonly paths: readonly string[] | null
  readonly extraPaths: readonly string[]
  readonly maxAge: number
}

/** Options with defaults filled in. */
export interface ResolvedTwoFactor {
  readonly method: PreferredMethod
  readonly issuer: string | undefined
  readonly digits: number
  readonly period: number
  readonly otpLength: number
  readonly otpExpiresIn: number
  readonly sendCode: ((data: SendCodeData) => void | Promise<void>) | undefined
  readonly sendSms: ((data: SendSmsData) => void | Promise<void>) | undefined
  readonly backupCodeAmount: number
  /** Step-up lifetime and the app's own routes, or null when step-up is off. */
  readonly stepUp: ResolvedStepUp | null
}

/** The `twoFactor` row of one user. */
export interface TwoFactorRow {
  readonly id: string
  readonly userId: string
  /** The TOTP secret, encrypted. Null when only email codes are used. */
  readonly secret: string | null
  /** Hashes of unused backup codes. */
  readonly backupCodes: string[]
  /** Methods explicitly enrolled by this user (`totp`, `email-otp`, `sms`). */
  readonly methods?: readonly PreferredMethod[] | null
  /** When the authenticator app was confirmed, or null while setup is pending. */
  readonly totpConfirmedAt: Date | null
  /** The last time step used, so a code works once. */
  readonly lastTotpStep: number | null
  /** A new authenticator waiting for its first code, encrypted. */
  readonly pendingSetup?: string | null
  readonly [key: string]: unknown
}
