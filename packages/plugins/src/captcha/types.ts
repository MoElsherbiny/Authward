/** The captcha services Authward can check. */
export type CaptchaProvider = 'cloudflare-turnstile' | 'hcaptcha' | 'google-recaptcha'

/** Options for {@link captcha}. */
export interface CaptchaOptions {
  /** The captcha service: Cloudflare Turnstile, hCaptcha or Google reCAPTCHA. */
  readonly provider: CaptchaProvider
  /** The secret key from the captcha service. Keep it in an environment variable. */
  readonly secretKey: string
  /** reCAPTCHA v3 only: the lowest score that passes, 0 to 1. Default 0.5. */
  readonly minScore?: number
  /** Paths that always need a captcha. Default: sign-up, password reset and code requests. */
  readonly endpoints?: readonly string[]
  /**
   * Sign-in paths that need a captcha only once an IP looks risky: after
   * `failedSignInsBeforeCaptcha` wrong passwords or codes in 15 minutes. Default: every sign-in path.
   */
  readonly signInEndpoints?: readonly string[]
  /** Failed sign-ins from one IP before its sign-ins need a captcha. Default 3. 0 means always. */
  readonly failedSignInsBeforeCaptcha?: number
  /** For tests and other runtimes. Default: the global fetch. */
  readonly fetch?: typeof fetch
}

/** What a check found. */
export interface CaptchaResult {
  readonly success: boolean
  readonly score?: number | undefined
}
