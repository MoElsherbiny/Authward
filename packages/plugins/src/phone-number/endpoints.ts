import {
  type AuthwardError,
  applyPasswordReset,
  claimSignInAttempt,
  clearFailedSignIns,
  completeSignIn,
  createEndpoint,
  type Endpoint,
  emitEvent,
  findCredentialAccount,
  getCurrentSession,
  requireRecentIdentity,
  type SessionData,
  type SignInChallenge,
  type StandardSchemaV1,
  verifyPassword,
} from '@authward/core'
import { z } from 'zod'
import { pluginError } from '../shared/errors'
import {
  checkPhoneCode,
  normalizePhoneNumber,
  peekPhoneCode,
  sendPhoneCode,
  sendVerifyCode,
} from './service'
import type { ResolvedPhoneNumber } from './types'
import { findUserByPhone, markVerified, userForVerifiedNumber } from './users'

const phone = z.string().max(32).transform(normalizePhoneNumber)
const code = z
  .string()
  .trim()
  .regex(/^\d{6,8}$/)
const password = z.string().min(1).max(1024)

/** Body with a phone number only. */
export interface PhoneBody {
  readonly phoneNumber: string
}
/** Body for `POST /phone-number/verify`. */
export interface PhoneVerifyBody extends PhoneBody {
  readonly code: string
}
/** Body for `POST /sign-in/phone-number`. */
export interface PhonePasswordBody extends PhoneBody {
  readonly password: string
}
/** Body for `POST /phone-number/reset-password`. */
export interface PhoneResetBody extends PhoneBody {
  readonly otp: string
  readonly newPassword: string
}

const phoneBody: StandardSchemaV1<PhoneBody> = z.object({ phoneNumber: phone })
const verifyBody: StandardSchemaV1<PhoneVerifyBody> = z.object({ phoneNumber: phone, code })
const passwordBody: StandardSchemaV1<PhonePasswordBody> = z.object({ phoneNumber: phone, password })
const resetBody: StandardSchemaV1<PhoneResetBody> = z.object({
  phoneNumber: phone,
  otp: code,
  newPassword: password,
})

type Status = { status: boolean }
const ok: Status = { status: true }
type SignedIn = SessionData | SignInChallenge

/** The phone number endpoints. */
export type PhoneNumberEndpoints = {
  readonly sendPhoneNumberOTP: Endpoint<
    '/phone-number/send-otp',
    'POST',
    typeof phoneBody,
    undefined,
    Status
  >
  readonly verifyPhoneNumber: Endpoint<
    '/phone-number/verify',
    'POST',
    typeof verifyBody,
    undefined,
    SignedIn | Status
  >
  readonly signInPhoneNumber: Endpoint<
    '/sign-in/phone-number',
    'POST',
    typeof passwordBody,
    undefined,
    SignedIn
  >
  readonly requestPasswordResetPhoneNumber: Endpoint<
    '/phone-number/request-password-reset',
    'POST',
    typeof phoneBody,
    undefined,
    Status
  >
  readonly resetPasswordPhoneNumber: Endpoint<
    '/phone-number/reset-password',
    'POST',
    typeof resetBody,
    undefined,
    Status
  >
}

const wrongPassword = (): AuthwardError => pluginError('INVALID_PHONE_NUMBER_OR_PASSWORD')

/** Builds the endpoints for these settings. */
export function phoneNumberEndpoints(settings: ResolvedPhoneNumber): PhoneNumberEndpoints {
  return {
    /** Sends a one-time code by SMS. */
    sendPhoneNumberOTP: createEndpoint(
      '/phone-number/send-otp',
      { method: 'POST', blockImpersonation: true, body: phoneBody },
      async (ctx): Promise<Status> => {
        const number = ctx.body.phoneNumber
        const current = await getCurrentSession(ctx, { disableCookieCache: true })
        if (current) {
          await requireRecentIdentity(ctx, current)
          const isGuest = (current.user as { isAnonymous?: unknown }).isAnonymous === true
          await sendVerifyCode(ctx, settings, number, current.user.id, isGuest)
          return ok
        }
        await sendPhoneCode(ctx, settings, number, 'sign-in', async () => {
          const known = await findUserByPhone(ctx, number)
          return known !== null || settings.options.signUpOnVerification !== undefined
        })
        return ok
      },
    ),
    /** Verifies a phone number with a code, and signs in or links it. */
    verifyPhoneNumber: createEndpoint(
      '/phone-number/verify',
      { method: 'POST', stepUp: true, body: verifyBody },
      async (ctx): Promise<SignedIn | Status> => {
        const { phoneNumber: number, code } = ctx.body
        // A verified number can reset the password, so changing it needs a recent proof.
        const current = await getCurrentSession(ctx, { disableCookieCache: true })
        if (current) {
          await requireRecentIdentity(ctx, current)
          await checkPhoneCode(ctx, settings, {
            number,
            purpose: 'verify',
            code,
            userId: current.user.id,
          })
          const owner = await findUserByPhone(ctx, number)
          if (owner && owner.id !== current.user.id) throw pluginError('PHONE_NUMBER_IN_USE')
          await markVerified(ctx, { ...current.user, ...(owner ?? {}) }, number)
          return ok
        }
        await checkPhoneCode(ctx, settings, { number, purpose: 'sign-in', code }, () =>
          findUserByPhone(ctx, number),
        )
        const user = await userForVerifiedNumber(ctx, settings, number)
        return completeSignIn(ctx, user, 'phone-number')
      },
    ),
    /** Signs in with a phone number and password. */
    signInPhoneNumber: createEndpoint(
      '/sign-in/phone-number',
      { method: 'POST', body: passwordBody },
      async (ctx): Promise<SignedIn> => {
        const lockKey = `phone:${ctx.body.phoneNumber}`
        await claimSignInAttempt(ctx.context, lockKey)
        const found = await findUserByPhone(ctx, ctx.body.phoneNumber)
        const user = found?.phoneNumberVerified ? found : null
        const account = user ? await findCredentialAccount(ctx.context.store, user.id) : null
        const valid = await verifyPassword(ctx.context, account?.passwordHash, ctx.body.password)
        if (!user || !valid) {
          await emitEvent(ctx, {
            type: 'sign-in.failed',
            userId: user?.id ?? null,
            detail: { method: 'phone-number' },
          })
          throw wrongPassword()
        }
        await clearFailedSignIns(ctx.context, lockKey)
        return completeSignIn(ctx, user, 'phone-number-password')
      },
    ),
    /** Sends a password reset code by SMS. */
    requestPasswordResetPhoneNumber: createEndpoint(
      '/phone-number/request-password-reset',
      { method: 'POST', body: phoneBody },
      async (ctx): Promise<Status> => {
        const number = ctx.body.phoneNumber
        await sendPhoneCode(ctx, settings, number, 'reset-password', async () => {
          const user = await findUserByPhone(ctx, number)
          return user?.phoneNumberVerified === true
        })
        return ok
      },
    ),
    /** Sets a new password with a code sent by SMS. */
    resetPasswordPhoneNumber: createEndpoint(
      '/phone-number/reset-password',
      { method: 'POST', body: resetBody },
      async (ctx): Promise<Status> => {
        const { phoneNumber: number, otp } = ctx.body
        const owner = () => findUserByPhone(ctx, number)
        // The code comes first: password errors would show that the account exists.
        const input = { number, purpose: 'reset-password', code: otp } as const
        const useCode = await peekPhoneCode(ctx, settings, input, owner)
        const user = await owner()
        if (!user?.phoneNumberVerified) throw pluginError('INVALID_OTP')
        await applyPasswordReset(ctx, user, ctx.body.newPassword, useCode)
        await clearFailedSignIns(ctx.context, `phone:${number}`)
        return ok
      },
    ),
  }
}
