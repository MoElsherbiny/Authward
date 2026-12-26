import {
  confirmIdentity,
  type EndpointContext,
  requireSession,
  type SessionData,
  steppedUpWithin,
} from '@authward/core'
import { pluginError } from '../shared/errors'
import { type AnyUser, twoFactorOn } from './delivery'
import type { ResolvedTwoFactor } from './types'

/**
 * Requires explicit proof of identity (password or a recent two-factor step-up), never the
 * 10-minute `freshAge` window, so a stolen session cookie cannot weaken or rotate two-factor.
 * @throws AuthwardError INVALID_PASSWORD or STEP_UP_REQUIRED
 */
export async function reauthenticated(
  ctx: EndpointContext,
  settings: ResolvedTwoFactor,
  password: string | undefined,
  existing?: SessionData,
): Promise<SessionData> {
  const current = existing ?? (await requireSession(ctx))
  if (password !== undefined) {
    await confirmIdentity(ctx, current.session, password)
    return current
  }
  const maxAge = settings.stepUp?.maxAge ?? 600
  if (await steppedUpWithin(ctx, current.session.id, maxAge)) return current
  throw pluginError('STEP_UP_REQUIRED')
}

/**
 * Asks for the proof that fits the user: a full one once two-factor is on, and otherwise the
 * password or a fresh session.
 * @throws AuthwardError UNAUTHORIZED, INVALID_PASSWORD, STEP_UP_REQUIRED or SESSION_NOT_FRESH
 */
export async function provenUser(
  ctx: EndpointContext,
  settings: ResolvedTwoFactor,
  password: string | undefined,
): Promise<AnyUser> {
  const current = await requireSession(ctx)
  const user = current.user as AnyUser
  if (twoFactorOn(user)) await reauthenticated(ctx, settings, password, current)
  else await confirmIdentity(ctx, current.session, password)
  return user
}
