import { AuthwardError } from '../domain/errors'
import type { EndpointContext } from '../http/endpoint'
import type { SessionData } from '../session/session-data'
import { isFreshSession, steppedUpWithin } from '../sign-in/step-up'

/** How recent a second-factor check must be, in seconds. */
const STEP_UP_WINDOW = 600

/**
 * Guards adding or removing a way into the account, such as a passkey or a phone number, so
 * a stolen session cookie is not enough. Users with two-factor on must have passed a second
 * factor in the last ten minutes. Others must have signed in, or confirmed their password, within `session.freshAge`.
 * @throws AuthwardError STEP_UP_REQUIRED or SESSION_NOT_FRESH
 */
export async function requireRecentIdentity(
  ctx: Pick<EndpointContext, 'context'>,
  current: SessionData,
): Promise<void> {
  const { session, user } = current
  if (await steppedUpWithin(ctx, session.id, STEP_UP_WINDOW)) return
  if ((user as { twoFactorEnabled?: unknown }).twoFactorEnabled === true)
    throw new AuthwardError('STEP_UP_REQUIRED', {
      status: 403,
      message: 'Confirm it is you with your second factor first.',
    })
  if (!(await isFreshSession(ctx, session))) throw new AuthwardError('SESSION_NOT_FRESH')
}
