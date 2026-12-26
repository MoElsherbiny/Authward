/**
 * Two-factor sign-in.
 * @packageDocumentation
 */

export { type ImportTwoFactorTarget, importTwoFactor } from './import'
export { type TwoFactorEndpoints, type TwoFactorFields, twoFactor } from './plugin'
export type {
  ConfirmBody,
  EnableBody,
  PasswordBody,
  StepUpBody,
  StepUpSendBody,
  VerifyBody,
} from './schemas'
export type { EnableResult } from './setup-endpoints'
export { totpCode, totpURI, verifyTotp } from './totp'
export type {
  PreferredMethod,
  SendCodeData,
  SendSmsData,
  StepUpOptions,
  TwoFactorMethod,
  TwoFactorOptions,
} from './types'
