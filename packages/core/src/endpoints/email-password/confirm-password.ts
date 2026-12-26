import { z } from 'zod'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { requireSession } from '../../session/current-session'
import { markIdentityConfirmed } from '../../sign-in/step-up'
import type { StandardSchemaV1 } from '../../validation/standard-schema'
import { checkCurrentPassword, done, type StatusResult } from './guards'

/** Body for `confirmPassword`. */
export interface ConfirmPasswordBody {
  /** The current password. */
  readonly password: string
}

const confirmPasswordBody: StandardSchemaV1<ConfirmPasswordBody> = z.object({
  password: z.string().min(1).max(1024),
})

/**
 * `POST /confirm-password`: asks a signed-in user for their password again. The session then
 * counts as fresh for `session.freshAge`, so a sensitive change that answered
 * `SESSION_NOT_FRESH` can go on without signing out.
 * @throws AuthwardError UNAUTHORIZED, INVALID_PASSWORD or TOO_MANY_REQUESTS
 */
export const confirmPassword: Endpoint<
  '/confirm-password',
  'POST',
  typeof confirmPasswordBody,
  undefined,
  StatusResult
> = createEndpoint(
  '/confirm-password',
  { method: 'POST', blockImpersonation: true, body: confirmPasswordBody },
  async (ctx): Promise<StatusResult> => {
    const { session } = await requireSession(ctx)
    await checkCurrentPassword(ctx, session, ctx.body.password)
    await markIdentityConfirmed(ctx, session.id)
    return done
  },
)
