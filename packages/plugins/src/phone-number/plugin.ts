import type { AuthPlugin } from '@authward/core'
import { PLUGIN_ERROR_CODES } from '../shared/errors'
import { otpSchema } from '../shared/otp'
import { withSmsPolicy } from '../shared/sms-policy'
import { type PhoneNumberEndpoints, phoneNumberEndpoints } from './endpoints'
import { resolvePhoneNumber, smsPolicy } from './service'
import type { PhoneNumberOptions } from './types'

/** What `phoneNumber` adds to the user. */
export type PhoneNumberFields = {
  readonly user: { phoneNumber: string | null; phoneNumberVerified: boolean | null }
}

/**
 * Sign-in and verification by SMS or WhatsApp code, sign-in with a phone number and
 * password, and password reset by code. Numbers must be in international (E.164) form.
 * Each number gets at most `maxCodesPerHour` codes and each IP three sends a minute, and
 * `allowedCountries` blocks SMS pumping fraud to costly countries. `twoFactor` texts follow the
 * same limits.
 * @example
 * phoneNumber({ sms: twilioSms({ accountSid, authToken, from }), allowedCountries: ['US', 'CA'] })
 */
export function phoneNumber(
  options: PhoneNumberOptions,
): AuthPlugin<PhoneNumberEndpoints, PhoneNumberFields> {
  const settings = resolvePhoneNumber(options)
  const plugin: AuthPlugin<PhoneNumberEndpoints, PhoneNumberFields> = {
    id: 'phone-number',
    schema: {
      ...otpSchema,
      user: {
        fields: {
          phoneNumber: { type: 'string', required: false, unique: true, input: false },
          phoneNumberVerified: {
            type: 'boolean',
            required: false,
            defaultValue: false,
            input: false,
          },
        },
      },
    },
    credentials: { userFields: { phoneNumber: null, phoneNumberVerified: false } },
    endpoints: phoneNumberEndpoints(settings),
    $ERROR_CODES: PLUGIN_ERROR_CODES,
    rateLimit: [
      { path: '/phone-number/send-otp', window: 60, max: 3 },
      { path: '/phone-number/request-password-reset', window: 60, max: 3 },
      { path: '/phone-number/verify', window: 60, max: 5 },
      { path: '/phone-number/reset-password', window: 60, max: 5 },
      { path: '/sign-in/phone-number', window: 60, max: 5 },
    ],
  }
  return withSmsPolicy(plugin, smsPolicy(settings))
}
