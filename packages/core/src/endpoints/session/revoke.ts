import { AuthwardError } from '../../domain/errors'
import { emitEvent } from '../../events/emit'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { requireSession } from '../../session/current-session'
import { clearSessionCookies } from '../../session/session-cookies'
import { confirmIdentity } from '../email-password/guards'
import { revokeOtherSessionsBody, revokeSessionBody } from './schemas'

/** What the revoke and sign-out endpoints answer. */
export interface SuccessResult {
  readonly success: true
}

const success: SuccessResult = { success: true }

/**
 * `POST /revoke-session`: ends one of the signed-in user's sessions by id. Another
 * user's session id gives `NOT_FOUND`, so ids of other users cannot be probed. Ending a
 * session other than this one needs a recent sign-in or the current password, so a
 * stolen session can't sign out the real owner.
 */
export const revokeSession: Endpoint<
  '/revoke-session',
  'POST',
  typeof revokeSessionBody,
  undefined,
  SuccessResult
> = createEndpoint(
  '/revoke-session',
  { method: 'POST', blockImpersonation: true, body: revokeSessionBody },
  async (ctx): Promise<SuccessResult> => {
    const current = await requireSession(ctx)
    const target = await ctx.context.sessions.findById(ctx.body.sessionId)
    if (!target || target.userId !== current.user.id) throw new AuthwardError('NOT_FOUND')
    if (target.id !== current.session.id)
      await confirmIdentity(ctx, current.session, ctx.body.password)
    await ctx.context.sessions.revoke(target)
    await emitEvent(ctx, { type: 'session.revoked', userId: target.userId, sessionId: target.id })
    if (target.id === current.session.id) clearSessionCookies(ctx)
    return success
  },
)

/** `POST /revoke-sessions`: ends every session of the signed-in user, this one too. */
export const revokeSessions: Endpoint<
  '/revoke-sessions',
  'POST',
  undefined,
  undefined,
  SuccessResult
> = createEndpoint(
  '/revoke-sessions',
  { method: 'POST', blockImpersonation: true },
  async (ctx): Promise<SuccessResult> => {
    const { user } = await requireSession(ctx)
    await ctx.context.sessions.revokeForUser(user.id)
    await emitEvent(ctx, { type: 'session.revoked', userId: user.id, detail: { scope: 'all' } })
    clearSessionCookies(ctx)
    return success
  },
)

/**
 * `POST /revoke-other-sessions`: ends every session of the user except this one. Needs a
 * recent sign-in or the current password, so a stolen session can't lock the owner out.
 */
export const revokeOtherSessions: Endpoint<
  '/revoke-other-sessions',
  'POST',
  typeof revokeOtherSessionsBody,
  undefined,
  SuccessResult
> = createEndpoint(
  '/revoke-other-sessions',
  { method: 'POST', blockImpersonation: true, body: revokeOtherSessionsBody },
  async (ctx): Promise<SuccessResult> => {
    const { user, session } = await requireSession(ctx)
    await confirmIdentity(ctx, session, ctx.body.password)
    await ctx.context.sessions.revokeForUser(user.id, session.id)
    await emitEvent(ctx, { type: 'session.revoked', userId: user.id, detail: { scope: 'others' } })
    return success
  },
)
