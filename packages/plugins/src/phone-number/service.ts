import {
  AuthwardError,
  claimSignInAttempt,
  clearFailedSignIns,
  clientIpOf,
  type EndpointContext,
} from '@authward/core'
import { deliverPrivately } from '../shared/deliver'
import { pluginError } from '../shared/errors'
import { checkOtp, issueOtp } from '../shared/otp'
import { countryFilter } from '../shared/phone-countries'
import { type SmsPolicy, takeSmsBudget } from '../shared/sms-policy'
import { HOUR, takeFromBudget } from '../shared/throttle'
import { reportWrongCode } from '../shared/wrong-code'
import type { PhoneNumberOptions, PhoneOtpData, ResolvedPhoneNumber } from './types'

const invalid = (message: string): AuthwardError =>
  new AuthwardError('INVALID_OPTIONS', { message: `phoneNumber: ${message}` })

const inRange = (value: number, min: number, max: number): boolean =>
  Number.isInteger(value) && value >= min && value <= max

/** Checks the options and fills in defaults. */
export function resolvePhoneNumber(options: PhoneNumberOptions): ResolvedPhoneNumber {
  const length = options.otpLength ?? 6
  if (!inRange(length, 6, 8)) throw invalid('otpLength must be 6 to 8.')
  if (!options.sms && !options.sendOTP) throw invalid('give sms or sendOTP.')
  const expiresIn = options.expiresIn ?? 300
  if (!inRange(expiresIn, 30, 3600))
    throw invalid('expiresIn must be a whole number of seconds from 30 to 3600.')
  const allowedAttempts = options.allowedAttempts ?? 3
  if (!inRange(allowedAttempts, 1, 20))
    throw invalid('allowedAttempts must be a whole number from 1 to 20.')
  const maxCodesPerHour = options.maxCodesPerHour ?? 5
  if (!inRange(maxCodesPerHour, 1, 1000))
    throw invalid('maxCodesPerHour must be a whole number from 1 to 1000.')
  const perUser = options.maxCodesPerUserPerHour
  if (perUser !== undefined && !inRange(perUser, 1, 1000))
    throw invalid('maxCodesPerUserPerHour must be a whole number from 1 to 1000.')
  const overall = options.maxCodesPerHourOverall
  if (overall !== undefined && !inRange(overall, 1, 1_000_000))
    throw invalid('maxCodesPerHourOverall must be a whole number from 1 to 1000000.')
  return { options, length, expiresIn, allowedAttempts, maxCodesPerHour }
}

const E164 = /^\+[1-9]\d{6,14}$/

/**
 * Turns `+1 (415) 555-0123` into `+14155550123`.
 * @throws INVALID_PHONE_NUMBER when it is not an international number
 */
export function normalizePhoneNumber(input: string): string {
  const number = input.trim().replace(/[\s().-]/g, '')
  if (!E164.test(number)) throw pluginError('INVALID_PHONE_NUMBER')
  return number
}

/** The rules for texts, which `twoFactor` follows too. */
export function smsPolicy(settings: ResolvedPhoneNumber): SmsPolicy {
  const { allowedCountries, validatePhoneNumber } = settings.options
  const inCountry = allowedCountries ? countryFilter(allowedCountries) : () => true
  return {
    async checkAllowed(number) {
      if (!inCountry(number)) throw pluginError('PHONE_NUMBER_NOT_ALLOWED')
      if (validatePhoneNumber && !(await validatePhoneNumber(number)))
        throw pluginError('INVALID_PHONE_NUMBER')
    },
    perNumber: settings.maxCodesPerHour,
    perUser: settings.options.maxCodesPerUserPerHour ?? 10,
    overall: settings.options.maxCodesPerHourOverall,
  }
}

type Purpose = PhoneOtpData['purpose']

/** Sends the message the way the app chose. */
async function text(
  ctx: EndpointContext,
  settings: ResolvedPhoneNumber,
  data: PhoneOtpData,
): Promise<void> {
  const { sms, sendOTP, message } = settings.options
  if (!sms) return sendOTP?.(data, ctx.request ?? new Request('http://localhost'))
  const minutes = Math.max(1, Math.round(settings.expiresIn / 60))
  const body =
    message?.(data.code) ?? `Your code is ${data.code}. It expires in ${minutes} minutes.`
  await sms({ to: data.phoneNumber, body })
}

/** Max texts per hour an IP may trigger via rotated anonymous guest sessions without phone sign-up. */
const GUEST_IP_LIMIT = 3

/** Texts a code to a number the signed-in user wants to add. A failed send is an error. */
export async function sendVerifyCode(
  ctx: EndpointContext,
  settings: ResolvedPhoneNumber,
  number: string,
  userId: string,
  isAnonymous = false,
): Promise<void> {
  if (isAnonymous) {
    const cap = settings.options.signUpOnVerification
      ? settings.maxCodesPerHour
      : Math.min(settings.maxCodesPerHour, GUEST_IP_LIMIT)
    const ip = clientIpOf(ctx) ?? 'unknown'
    if (!(await takeFromBudget(ctx.context, `sms-guest-ip:${ip}`, cap, HOUR)))
      throw pluginError('TOO_MANY_CODES')
  }
  await takeSmsBudget(ctx.context, number, userId)
  // Bind verify OTPs to the requesting user so another user cannot overwrite or steal them.
  const code = await issueOtp(ctx.context, 'phone-verify', `${userId}:${number}`, settings)
  await text(ctx, settings, { phoneNumber: number, code, purpose: 'verify' })
}

/**
 * Texts a code to someone who isn't signed in. The number is checked and counted before anyone
 * looks for its owner, and a number nobody has gets the same work and answer but no text, so
 * the caller can't tell which numbers have accounts.
 * @param hasReader finds out whether the code should really go out
 */
export async function sendPhoneCode(
  ctx: EndpointContext,
  settings: ResolvedPhoneNumber,
  number: string,
  purpose: Purpose,
  hasReader: () => Promise<boolean>,
): Promise<void> {
  await takeSmsBudget(ctx.context, number, null)
  const real = await hasReader()
  const code = await issueOtp(ctx.context, `phone-${purpose}`, number, settings)
  const send = () => text(ctx, settings, { phoneNumber: number, code, purpose })
  await deliverPrivately(ctx, 'phoneNumber', real ? send : null)
}

/**
 * Checks a code for the number without using it up. Wrong tries count per number (or per user
 * for `verify`) across new codes, with the `lockout` settings of `emailAndPassword`.
 * @param owner the user with this number, for the `sign-in.failed` event; leave it out for a
 * signed-in user who only mistyped a code
 * @returns a function that uses the code up, false when another request did so first
 * @throws TOO_MANY_ATTEMPTS when the code is now locked, INVALID_OTP when it is wrong, or
 * TOO_MANY_REQUESTS while the number is locked
 */
export async function peekPhoneCode(
  ctx: EndpointContext,
  settings: ResolvedPhoneNumber,
  input: {
    readonly number: string
    readonly purpose: Purpose
    readonly code: string
    readonly userId?: string
  },
  owner?: () => Promise<{ readonly id: string } | null>,
): Promise<() => Promise<boolean>> {
  const { number, purpose, code, userId } = input
  const subject = purpose === 'verify' && userId ? `${userId}:${number}` : number
  const lockKey = `phone-otp:${subject}`
  await claimSignInAttempt(ctx.context, lockKey)
  const kind = `phone-${purpose}`
  const check = await checkOtp(ctx.context, kind, subject, code, settings.allowedAttempts)
  if (check.result === 'ok') {
    await clearFailedSignIns(ctx.context, lockKey)
    return check.use
  }
  if (owner) await reportWrongCode(ctx, (await owner())?.id ?? null, 'phone-number', purpose)
  throw pluginError(check.result === 'locked' ? 'TOO_MANY_ATTEMPTS' : 'INVALID_OTP')
}

/** Checks a code and uses it up. Throws like {@link peekPhoneCode}. */
export async function checkPhoneCode(...args: Parameters<typeof peekPhoneCode>): Promise<void> {
  const use = await peekPhoneCode(...args)
  if (!(await use())) throw pluginError('INVALID_OTP')
}
