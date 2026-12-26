import type { SmsSender } from '../shared/sms'

/** What `sendOTP` gets. */
export interface PhoneOtpData {
  readonly phoneNumber: string
  readonly code: string
  readonly purpose: 'sign-in' | 'verify' | 'reset-password'
}

/** Options for {@link phoneNumber}. */
export interface PhoneNumberOptions {
  /** Sends a ready-made message, such as `twilioSms(...)`. Give this or `sendOTP`. */
  readonly sms?: SmsSender
  /** Sends the code your own way. Give this or `sms`. */
  readonly sendOTP?: (data: PhoneOtpData, request: Request) => void | Promise<void>
  /** The text `sms` sends. Default: "Your code is 123456. It expires in 5 minutes." */
  readonly message?: (code: string) => string
  /**
   * Where codes may go: two-letter country codes such as `US`, or number prefixes such as
   * `+49`. `+1` means the US and Canada only, and `+44` leaves out the Channel Islands, the Isle
   * of Man and personal numbers. Default: everywhere. Set it in production.
   */
  readonly allowedCountries?: readonly string[]
  /** Digits in a code, 6 to 8. Default 6. */
  readonly otpLength?: number
  /** Seconds a code works. Default 300. */
  readonly expiresIn?: number
  /** Wrong tries before the code is deleted. Default 3. */
  readonly allowedAttempts?: number
  /** Codes one number may get per hour, two-factor texts included. Default 5. */
  readonly maxCodesPerHour?: number
  /** Codes one user may have sent per hour, to any number. Default 10. */
  readonly maxCodesPerUserPerHour?: number
  /**
   * Codes the whole app may send per hour. It caps the bill of an attack, but an attacker can
   * also use it up, so set it well above your busiest hour. Default: no limit.
   */
  readonly maxCodesPerHourOverall?: number
  /** Create a user when an unknown number is verified. Without it, unknown numbers can't sign in. */
  readonly signUpOnVerification?: {
    /** A placeholder email for the new user, such as `${number}@phone.example.com`. */
    readonly getTempEmail: (phoneNumber: string) => string
    readonly getTempName?: (phoneNumber: string) => string
  }
  /** Checks the number further, such as with a carrier lookup. Return false to refuse it. */
  readonly validatePhoneNumber?: (phoneNumber: string) => boolean | Promise<boolean>
}

/** {@link PhoneNumberOptions} with defaults. */
export interface ResolvedPhoneNumber {
  readonly options: PhoneNumberOptions
  readonly length: number
  readonly expiresIn: number
  readonly allowedAttempts: number
  readonly maxCodesPerHour: number
}
