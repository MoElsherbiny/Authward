import { AuthwardError, type EndpointContext, type User } from '@authward/core'
import { pluginError } from '../shared/errors'
import { takeSmsBudget } from '../shared/sms-policy'
import { HOUR, takeFromBudget } from '../shared/throttle'
import { issueCode } from './codes'
import type { ResolvedTwoFactor } from './types'

/** A user row with the fields other plugins add, such as `phoneNumber`. */
export type AnyUser = User & Record<string, unknown>

/** The user's phone number when the phone number plugin has verified it. */
export function verifiedPhone(user: AnyUser): string | null {
  const phone = user.phoneNumber
  return typeof phone === 'string' && user.phoneNumberVerified === true ? phone : null
}

/** Whether the user turned two-factor on. */
export const twoFactorOn = (user: AnyUser): boolean => user.twoFactorEnabled === true

/** Emailed codes one user may ask for in an hour. */
const MAX_EMAILS = 10

/**
 * Sends an email code to the user.
 * @throws AuthwardError TOO_MANY_CODES past the hourly limit
 */
export async function sendEmailCode(
  ctx: EndpointContext,
  settings: ResolvedTwoFactor,
  user: User,
): Promise<void> {
  if (!settings.sendCode) throw new AuthwardError('FEATURE_DISABLED')
  const { otpLength, otpExpiresIn: expiresIn } = settings
  if (!(await takeFromBudget(ctx.context, `two-factor-email:${user.id}`, MAX_EMAILS, HOUR)))
    throw pluginError('TOO_MANY_CODES')
  const code = await issueCode(ctx.context, 'email', user.id, otpLength, expiresIn)
  await settings.sendCode({ user, email: user.email, code, expiresIn })
}

/**
 * Texts a code to the user's verified phone number. It counts towards the same hourly limits,
 * and follows the same country list, as the codes of the phone number plugin.
 * @throws AuthwardError TOO_MANY_CODES or PHONE_NUMBER_NOT_ALLOWED
 */
export async function sendSmsCode(
  ctx: EndpointContext,
  settings: ResolvedTwoFactor,
  user: AnyUser,
): Promise<void> {
  const phoneNumber = verifiedPhone(user)
  if (!settings.sendSms || !phoneNumber) throw new AuthwardError('FEATURE_DISABLED')
  const { otpLength, otpExpiresIn: expiresIn } = settings
  await takeSmsBudget(ctx.context, phoneNumber, user.id)
  const code = await issueCode(ctx.context, 'sms', user.id, otpLength, expiresIn)
  await settings.sendSms({ user, phoneNumber, code, expiresIn })
}

/** Sends a code when the method needs one. Authenticator apps and backup codes don't. */
export async function deliverCode(
  ctx: EndpointContext,
  settings: ResolvedTwoFactor,
  user: AnyUser,
  method: string | undefined,
): Promise<void> {
  if (method === 'email-otp') await sendEmailCode(ctx, settings, user)
  if (method === 'sms') await sendSmsCode(ctx, settings, user)
}
