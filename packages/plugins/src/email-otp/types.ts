/** What a code is for. */
export type EmailOtpType = 'sign-in' | 'email-verification' | 'forget-password'

/** What `sendVerificationOTP` gets. */
export interface EmailOtpData {
  readonly email: string
  readonly otp: string
  readonly type: EmailOtpType
}

/** Options for {@link emailOtp}. */
export interface EmailOtpOptions {
  /** Sends the code. Required. An error is logged and never shows in the answer. */
  readonly sendVerificationOTP: (data: EmailOtpData, request: Request) => void | Promise<void>
  /** Digits in a code, 6 to 8. Default 6. */
  readonly otpLength?: number
  /** Seconds a code works. Default 300. */
  readonly expiresIn?: number
  /** Wrong tries before the code is deleted. Default 3. */
  readonly allowedAttempts?: number
  /**
   * Codes one address may get per hour. Past it the answer stays the same and nothing is sent.
   * Default 10.
   */
  readonly maxCodesPerHour?: number
  /** Only existing users can sign in with a code. Default false. */
  readonly disableSignUp?: boolean
}

/** {@link EmailOtpOptions} with defaults. */
export interface ResolvedEmailOtp {
  readonly send: EmailOtpOptions['sendVerificationOTP']
  readonly length: number
  readonly expiresIn: number
  readonly allowedAttempts: number
  readonly maxCodesPerHour: number
  readonly disableSignUp: boolean
}
