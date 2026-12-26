/**
 * Phone numbers and SMS codes.
 * @packageDocumentation
 */

export type {
  PhoneBody,
  PhoneNumberEndpoints,
  PhonePasswordBody,
  PhoneResetBody,
  PhoneVerifyBody,
} from './endpoints'
export { type PhoneNumberFields, phoneNumber } from './plugin'
export { normalizePhoneNumber } from './service'
export type { PhoneNumberOptions, PhoneOtpData } from './types'
