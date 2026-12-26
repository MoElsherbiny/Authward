import { emitEvent } from '../../events/emit'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { clearSessionCookies, readSessionToken } from '../../session/session-cookies'
import type { SuccessResult } from './revoke'

/**
 * `POST /sign-out`: ends the current session and clears its cookies. It succeeds
 * even when nobody is signed in, so it is always safe to call.
 */
export const signOut: Endpoint<'/sign-out', 'POST', undefined, undefined, SuccessResult> =
  createEndpoint(
    '/sign-out',
    { method: 'POST', allowImpersonation: true },
    async (ctx): Promise<SuccessResult> => {
      const token = await readSessionToken(ctx)
      const session = token ? await ctx.context.sessions.findByToken(token) : null
      if (session) {
        await ctx.context.sessions.revoke(session)
        await emitEvent(ctx, { type: 'sign-out', userId: session.userId, sessionId: session.id })
      }
      clearSessionCookies(ctx)
      return { success: true }
    },
  )
