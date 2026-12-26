import {
  AuthwardError,
  createEndpoint,
  type Endpoint,
  markSteppedUp,
  requireSession,
  type StandardSchemaV1,
} from '@authward/core'
import { pluginError } from '../shared/errors'
import { takeFromBudget } from '../shared/throttle'
import { type AnyUser, deliverCode, twoFactorOn, verifiedPhone } from './delivery'
import { type StepUpBody, type StepUpSendBody, stepUpBody, stepUpSendBody } from './schemas'
import { candidateMethods, checkCode, findRow, methodsFor } from './service'
import type { ResolvedTwoFactor } from './types'

/** Wrong step-up codes allowed per user in {@link FAIL_WINDOW} seconds. */
const MAX_TRIES = 5
const FAIL_WINDOW = 900

type Status = { status: boolean }

/** The endpoints that confirm a signed-in user again before a sensitive action. */
export type TwoFactorStepUpEndpoints = {
  readonly sendStepUpCode: Endpoint<
    '/two-factor/step-up/send-code',
    'POST',
    StandardSchemaV1<StepUpSendBody>,
    undefined,
    Status
  >
  readonly stepUpTwoFactor: Endpoint<
    '/two-factor/step-up',
    'POST',
    StandardSchemaV1<StepUpBody>,
    undefined,
    Status
  >
}

async function signedInUser(ctx: Parameters<typeof requireSession>[0]) {
  const { session, user } = await requireSession(ctx)
  const row = await ctx.context.store.findOne<AnyUser>('user', [{ field: 'id', value: user.id }])
  if (!row || !twoFactorOn(row)) throw pluginError('TWO_FACTOR_NOT_ENABLED')
  return { sessionId: session.id, user: row }
}

/** Builds the step-up endpoints. They need a session and two-factor turned on. */
export function stepUpEndpoints(settings: ResolvedTwoFactor): TwoFactorStepUpEndpoints {
  /** Sends a code to confirm a sensitive action. */
  const sendStepUpCode: TwoFactorStepUpEndpoints['sendStepUpCode'] = createEndpoint(
    '/two-factor/step-up/send-code',
    { method: 'POST', blockImpersonation: true, body: stepUpSendBody },
    async (ctx): Promise<Status> => {
      const { user } = await signedInUser(ctx)
      const row = await findRow(ctx.context, user.id)
      const allowed = methodsFor(settings, row, verifiedPhone(user) !== null, true)
      if (!allowed.includes(ctx.body.method)) throw new AuthwardError('FEATURE_DISABLED')
      await deliverCode(ctx, settings, user, ctx.body.method)
      return { status: true }
    },
  )

  /**
   * Confirms a sensitive action with a second-step code and marks the session as freshly verified.
   */
  const stepUpTwoFactor: TwoFactorStepUpEndpoints['stepUpTwoFactor'] = createEndpoint(
    '/two-factor/step-up',
    { method: 'POST', blockImpersonation: true, body: stepUpBody },
    async (ctx): Promise<Status> => {
      const { sessionId, user } = await signedInUser(ctx)
      const budget = `two-factor-step-up:${user.id}`
      if (!(await takeFromBudget(ctx.context, budget, MAX_TRIES, FAIL_WINDOW)))
        throw new AuthwardError('TOO_MANY_REQUESTS')
      const row = await findRow(ctx.context, user.id)
      const allowed = methodsFor(settings, row, verifiedPhone(user) !== null, true)
      const { code, method } = ctx.body
      const tries = method ? allowed.filter((m) => m === method) : candidateMethods(code, allowed)
      for (const candidate of tries) {
        const input = { userId: user.id, method: candidate, code }
        if (!(await checkCode(ctx.context, settings, row, input))) continue
        await markSteppedUp(ctx, sessionId)
        return { status: true }
      }
      throw pluginError('INVALID_TWO_FACTOR_CODE')
    },
  )

  return { sendStepUpCode, stepUpTwoFactor }
}
