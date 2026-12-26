import type { AuthPlugin } from '@authward/core'
import { PLUGIN_ERROR_CODES } from '../shared/errors'
import { otpSchema } from '../shared/otp'
import { type EmailOtpEndpoints, emailOtpEndpoints } from './endpoints'
import { resolveEmailOtp } from './service'
import type { EmailOtpOptions } from './types'

/**
 * One-time email codes for sign-in, email verification and password reset. Codes are 6 to
 * 8 digits, kept only as keyed hashes, work for five minutes and are deleted after three
 * wrong tries. Each address gets at most `maxCodesPerHour` codes. Asking for a code never says
 * whether the email has an account.
 * @example
 * emailOtp({ sendVerificationOTP: ({ email, otp }) => sendEmail(email, `Your code: ${otp}`) })
 */
export function emailOtp(options: EmailOtpOptions): AuthPlugin<EmailOtpEndpoints> {
  const settings = resolveEmailOtp(options)
  return {
    id: 'email-otp',
    schema: otpSchema,
    endpoints: emailOtpEndpoints(settings),
    $ERROR_CODES: PLUGIN_ERROR_CODES,
    rateLimit: [
      { path: '/email-otp/*', window: 60, max: 3 },
      { path: '/sign-in/email-otp', window: 60, max: 5 },
    ],
  }
}
