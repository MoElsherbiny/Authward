import {
  AuthwardError,
  claimSignInAttempt,
  clearFailedSignIns,
  type EndpointContext,
  findUserByEmail,
  normalizeEmail,
} from '@authward/core'
import { deliverPrivately } from '../shared/deliver'
import { pluginError } from '../shared/errors'
import { checkOtp, issueOtp } from '../shared/otp'
import { takeEmailBudget } from '../shared/throttle'
import { reportWrongCode } from '../shared/wrong-code'
import type { EmailOtpOptions, EmailOtpType, ResolvedEmailOtp } from './types'

const purposeOf = (type: EmailOtpType): string => `email-otp-${type}`

/** Fills in defaults and checks the options. */
export function resolveEmailOtp(options: EmailOtpOptions): ResolvedEmailOtp {
  const length = options.otpLength ?? 6
  if (!Number.isInteger(length) || length < 6 || length > 8)
    throw new AuthwardError('INVALID_OPTIONS', { message: 'emailOtp: otpLength must be 6 to 8.' })
  const expiresIn = options.expiresIn ?? 300
  if (!Number.isInteger(expiresIn) || expiresIn < 30 || expiresIn > 3600)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'emailOtp: expiresIn must be a whole number of seconds from 30 to 3600.',
    })
  const allowedAttempts = options.allowedAttempts ?? 3
  if (!Number.isInteger(allowedAttempts) || allowedAttempts < 1 || allowedAttempts > 20)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'emailOtp: allowedAttempts must be a whole number from 1 to 20.',
    })
  const maxCodesPerHour = options.maxCodesPerHour ?? 10
  if (!Number.isInteger(maxCodesPerHour) || maxCodesPerHour < 1 || maxCodesPerHour > 1000)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'emailOtp: maxCodesPerHour must be a whole number from 1 to 1000.',
    })
  return {
    send: options.sendVerificationOTP,
    length,
    expiresIn,
    allowedAttempts,
    maxCodesPerHour,
    disableSignUp: options.disableSignUp ?? false,
  }
}

/**
 * Makes a code for this email and type and sends it, within the address's hourly budget. For
 * an address with no account the same work is done and a code is stored, but nothing is sent,
 * so neither the answer, the time nor later wrong tries tell the two apart.
 */
export async function sendCode(
  ctx: EndpointContext,
  settings: ResolvedEmailOtp,
  input: { readonly email: string; readonly type: EmailOtpType; readonly hasReader: boolean },
): Promise<void> {
  const email = normalizeEmail(input.email)
  const { type } = input
  if (!(await takeEmailBudget(ctx.context, 'email-otp', email, settings.maxCodesPerHour))) return
  const otp = await issueOtp(ctx.context, purposeOf(type), email, settings)
  const request = ctx.request ?? new Request('http://localhost/')
  await deliverPrivately(
    ctx,
    'sendVerificationOTP',
    input.hasReader ? () => settings.send({ email, otp, type }, request) : null,
  )
}

/**
 * Checks a code without using it up. Wrong tries count per address across new codes, with the
 * `lockout` settings of `emailAndPassword`, and are reported as `sign-in.failed`.
 * @returns a function that uses the code up, false when another request did so first
 * @throws AuthwardError INVALID_OTP, TOO_MANY_ATTEMPTS once the code was deleted, or
 * TOO_MANY_REQUESTS while the address is locked
 */
export async function peekCode(
  ctx: EndpointContext,
  settings: ResolvedEmailOtp,
  input: { readonly email: string; readonly type: EmailOtpType; readonly otp: string },
): Promise<() => Promise<boolean>> {
  const { context } = ctx
  const email = normalizeEmail(input.email)
  const lockKey = `email-otp:${email}`
  await claimSignInAttempt(context, lockKey)
  const purpose = purposeOf(input.type)
  const check = await checkOtp(context, purpose, email, input.otp, settings.allowedAttempts)
  if (check.result === 'ok') {
    await clearFailedSignIns(context, lockKey)
    return check.use
  }
  const user = await findUserByEmail(context.store, email)
  await reportWrongCode(ctx, user?.id ?? null, 'email-otp', input.type)
  throw pluginError(check.result === 'locked' ? 'TOO_MANY_ATTEMPTS' : 'INVALID_OTP')
}

/** Checks a code and uses it up. Throws like {@link peekCode}. */
export async function checkCode(
  ctx: EndpointContext,
  settings: ResolvedEmailOtp,
  input: Parameters<typeof peekCode>[2],
): Promise<void> {
  const use = await peekCode(ctx, settings, input)
  if (!(await use())) throw pluginError('INVALID_OTP')
}
