import {
  applyPasswordReset,
  claimUnverifiedUser,
  completeSignIn,
  createEndpoint,
  type Endpoint,
  emitEvent,
  findUserByEmail,
  passwordlessUser,
  type SessionData,
  type SignInChallenge,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { pluginError } from '../shared/errors'
import { checkCode, peekCode, sendCode } from './service'
import type { EmailOtpType, ResolvedEmailOtp } from './types'

const email = z.string().trim().email().max(255)
const otp = z
  .string()
  .trim()
  .regex(/^\d{6,8}$/)

/** Body for `POST /email-otp/send-verification-otp`. */
export interface SendOtpBody {
  readonly email: string
  readonly type: EmailOtpType
}
/** Body for `POST /sign-in/email-otp`. */
export interface SignInOtpBody {
  readonly email: string
  readonly otp: string
  readonly name?: string | undefined
}
/** Body for `POST /email-otp/verify-email`. */
export interface VerifyOtpBody {
  readonly email: string
  readonly otp: string
}
/** Body for `POST /email-otp/reset-password`. */
export interface ResetOtpBody {
  readonly email: string
  readonly otp: string
  readonly password: string
}

const sendBody: StandardSchemaV1<SendOtpBody> = z.object({
  email,
  type: z.enum(['sign-in', 'email-verification', 'forget-password']),
})
const signInBody: StandardSchemaV1<SignInOtpBody> = z.object({
  email,
  otp,
  name: z.string().trim().min(1).max(200).optional(),
})
const verifyBody: StandardSchemaV1<VerifyOtpBody> = z.object({ email, otp })
const resetBody: StandardSchemaV1<ResetOtpBody> = z.object({
  email,
  otp,
  password: z.string().min(1).max(1024),
})

type Status = { status: boolean }
const ok: Status = { status: true }

/** The email one-time code endpoints. */
export type EmailOtpEndpoints = {
  readonly sendVerificationOTP: Endpoint<
    '/email-otp/send-verification-otp',
    'POST',
    typeof sendBody,
    undefined,
    Status
  >
  readonly signInEmailOTP: Endpoint<
    '/sign-in/email-otp',
    'POST',
    typeof signInBody,
    undefined,
    SessionData | SignInChallenge
  >
  readonly verifyEmailOTP: Endpoint<
    '/email-otp/verify-email',
    'POST',
    typeof verifyBody,
    undefined,
    Status
  >
  readonly resetPasswordEmailOTP: Endpoint<
    '/email-otp/reset-password',
    'POST',
    typeof resetBody,
    undefined,
    Status
  >
}

/** Builds the endpoints for these settings. */
export function emailOtpEndpoints(settings: ResolvedEmailOtp): EmailOtpEndpoints {
  return {
    /** Sends a one-time code by email for sign-in, email verification or a password reset. */
    sendVerificationOTP: createEndpoint(
      '/email-otp/send-verification-otp',
      { method: 'POST', body: sendBody },
      async (ctx): Promise<Status> => {
        const user = await findUserByEmail(ctx.context.store, ctx.body.email)
        const { email, type } = ctx.body
        const signUp = type === 'sign-in' && !settings.disableSignUp
        await sendCode(ctx, settings, { email, type, hasReader: user !== null || signUp })
        return ok
      },
    ),
    /** Signs in with a one-time code sent by email. */
    signInEmailOTP: createEndpoint(
      '/sign-in/email-otp',
      { method: 'POST', body: signInBody },
      async (ctx): Promise<SessionData | SignInChallenge> => {
        await checkCode(ctx, settings, { ...ctx.body, type: 'sign-in' })
        const { user } = await passwordlessUser(ctx, {
          email: ctx.body.email,
          name: ctx.body.name,
          method: 'email-otp',
          disableSignUp: settings.disableSignUp,
        })
        return completeSignIn(ctx, user, 'email-otp')
      },
    ),
    /** Verifies the email address with a one-time code. */
    verifyEmailOTP: createEndpoint(
      '/email-otp/verify-email',
      { method: 'POST', body: verifyBody },
      async (ctx): Promise<Status> => {
        await checkCode(ctx, settings, { ...ctx.body, type: 'email-verification' })
        const user = await findUserByEmail(ctx.context.store, ctx.body.email)
        if (!user) throw pluginError('INVALID_OTP')
        if (!user.emailVerified) {
          await ctx.context.store.update('user', [{ field: 'id', value: user.id }], {
            emailVerified: true,
          })
          await emitEvent(ctx, { type: 'email.verified', userId: user.id })
        }
        return ok
      },
    ),
    /** Sets a new password with a code sent by email. */
    resetPasswordEmailOTP: createEndpoint(
      '/email-otp/reset-password',
      { method: 'POST', body: resetBody },
      async (ctx): Promise<Status> => {
        // The code comes first: password errors would show that the account exists.
        const useCode = await peekCode(ctx, settings, { ...ctx.body, type: 'forget-password' })
        const user = await findUserByEmail(ctx.context.store, ctx.body.email)
        if (!user) throw pluginError('INVALID_OTP')
        await applyPasswordReset(ctx, user, ctx.body.password, async () => {
          if (!(await useCode())) return false
          // The code reached the inbox, so it proves the email too.
          if (!user.emailVerified) await claimUnverifiedUser(ctx, user)
          return true
        })
        return ok
      },
    ),
  }
}
