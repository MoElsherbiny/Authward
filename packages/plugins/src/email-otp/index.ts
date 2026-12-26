/**
 * Email codes.
 * @packageDocumentation
 */

export type {
  EmailOtpEndpoints,
  ResetOtpBody,
  SendOtpBody,
  SignInOtpBody,
  VerifyOtpBody,
} from './endpoints'
export { emailOtp } from './plugin'
export type { EmailOtpData, EmailOtpOptions, EmailOtpType } from './types'
