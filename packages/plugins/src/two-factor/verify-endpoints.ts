import {
  AuthwardError,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  failPendingAttempt,
  finishChallenge,
  readPendingSignIn,
  reservePendingAttempt,
  type SessionData,
  type StandardSchemaV1,
} from '@authward/core'
import { pluginError } from '../shared/errors'
import { type AnyUser, sendEmailCode, sendSmsCode } from './delivery'
import { type VerifyBody, verifyBody } from './schemas'
import { candidateMethods, checkCode, signInMethods } from './service'
import type { ResolvedTwoFactor, TwoFactorMethod } from './types'

/** The endpoints used during a sign-in challenge. */
export type TwoFactorVerifyEndpoints = {
  readonly sendTwoFactorOtp: Endpoint<
    '/two-factor/send-otp',
    'POST',
    undefined,
    undefined,
    { status: boolean }
  >
  readonly sendTwoFactorSms: Endpoint<
    '/two-factor/send-sms',
    'POST',
    undefined,
    undefined,
    { status: boolean }
  >
  readonly verifyTwoFactor: Endpoint<
    '/two-factor/verify',
    'POST',
    StandardSchemaV1<VerifyBody>,
    undefined,
    SessionData
  >
}

/** The user of the sign-in waiting for its challenge, and what they may answer it with. */
async function pendingSignIn(ctx: EndpointContext, settings: ResolvedTwoFactor) {
  const pending = await readPendingSignIn(ctx)
  const user = await ctx.context.store.findOne<AnyUser>('user', [
    { field: 'id', value: pending.userId },
  ])
  if (!user) throw new AuthwardError('CHALLENGE_REQUIRED')
  return { user, ...(await signInMethods(ctx.context, settings, user, pending.method)) }
}

/** The pending user, when a code by this method is allowed for their sign-in. */
async function codeUser(
  ctx: EndpointContext,
  settings: ResolvedTwoFactor,
  method: TwoFactorMethod,
): Promise<AnyUser> {
  const { user, methods } = await pendingSignIn(ctx, settings)
  if (!methods.includes(method)) throw new AuthwardError('FEATURE_DISABLED')
  return user
}

/** Builds the endpoints used during a sign-in challenge. */
export function verifyEndpoints(settings: ResolvedTwoFactor): TwoFactorVerifyEndpoints {
  /** Sends a second-step code by email during a sign-in. */
  const sendTwoFactorOtp: TwoFactorVerifyEndpoints['sendTwoFactorOtp'] = createEndpoint(
    '/two-factor/send-otp',
    { method: 'POST' },
    async (ctx): Promise<{ status: boolean }> => {
      await sendEmailCode(ctx, settings, await codeUser(ctx, settings, 'email-otp'))
      return { status: true }
    },
  )

  /** Sends a second-step code by SMS during a sign-in. */
  const sendTwoFactorSms: TwoFactorVerifyEndpoints['sendTwoFactorSms'] = createEndpoint(
    '/two-factor/send-sms',
    { method: 'POST' },
    async (ctx): Promise<{ status: boolean }> => {
      await sendSmsCode(ctx, settings, await codeUser(ctx, settings, 'sms'))
      return { status: true }
    },
  )

  /** Checks a second-step code, backup code or trusted device, and finishes the sign-in. */
  const verifyTwoFactor: TwoFactorVerifyEndpoints['verifyTwoFactor'] = createEndpoint(
    '/two-factor/verify',
    { method: 'POST', body: verifyBody },
    async (ctx): Promise<SessionData> => {
      const attempt = await reservePendingAttempt(ctx)
      const { user, row, methods: allowed } = await pendingSignIn(ctx, settings)
      const { code, method, trustDevice } = ctx.body
      const tries = method ? allowed.filter((m) => m === method) : candidateMethods(code, allowed)
      for (const candidate of tries) {
        const input = { userId: user.id, method: candidate, code }
        if (await checkCode(ctx.context, settings, row, input))
          return finishChallenge(ctx, candidate, { trustDevice: trustDevice === true })
      }
      await failPendingAttempt(ctx, attempt)
      throw pluginError('INVALID_TWO_FACTOR_CODE')
    },
  )

  return { sendTwoFactorOtp, sendTwoFactorSms, verifyTwoFactor }
}
