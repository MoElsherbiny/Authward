import { createEndpoint, type PublicSession, toPublicRecord } from '@authward/core'
import type { Get, Post, Status } from '../shared/endpoint-types'
import { adminError } from './errors'
import {
  type RevokeUserSessionBody,
  revokeUserSessionBody,
  type UserIdBody,
  type UserIdQuery,
  userIdBody,
  userIdQuery,
} from './schemas'
import { audit, requireAdmin, targetUser } from './service'
import type { ResolvedAdmin } from './types'

/** The admin routes for a user's sessions. */
export type SessionEndpoints = {
  readonly listUserSessions: Get<
    '/admin/list-user-sessions',
    UserIdQuery,
    { sessions: PublicSession[] }
  >
  readonly revokeUserSession: Post<'/admin/revoke-user-session', RevokeUserSessionBody, Status>
  readonly revokeUserSessions: Post<'/admin/revoke-user-sessions', UserIdBody, Status>
}

/** Builds the admin routes that list and end a user's sessions. */
export function sessionEndpoints(settings: ResolvedAdmin): SessionEndpoints {
  return {
    /** Lists a user's active sessions. */
    listUserSessions: createEndpoint(
      '/admin/list-user-sessions',
      { method: 'GET', query: userIdQuery },
      async (ctx): Promise<{ sessions: PublicSession[] }> => {
        const caller = await requireAdmin(ctx, settings, 'session:list')
        const target = await targetUser(ctx, settings, caller, ctx.query.userId)
        const model = ctx.context.schema.session
        const sessions = await ctx.context.sessions.listForUser(target.id)
        return {
          sessions: sessions.map(
            (session) => (model ? toPublicRecord(model, session) : session) as PublicSession,
          ),
        }
      },
    ),
    /** Ends one of a user's sessions. */
    revokeUserSession: createEndpoint(
      '/admin/revoke-user-session',
      { method: 'POST', blockImpersonation: true, body: revokeUserSessionBody },
      async (ctx): Promise<{ status: boolean }> => {
        const caller = await requireAdmin(ctx, settings, 'session:revoke')
        const target = await targetUser(ctx, settings, caller, ctx.body.userId)
        const session = await ctx.context.sessions.findById(ctx.body.sessionId)
        if (!session || session.userId !== target.id) throw adminError('ADMIN_SESSION_NOT_FOUND')
        await ctx.context.sessions.revoke(session)
        await audit(ctx, 'session-revoked', caller, target.id, { session: session.id })
        return { status: true }
      },
    ),
    /** Ends all of a user's sessions. */
    revokeUserSessions: createEndpoint(
      '/admin/revoke-user-sessions',
      { method: 'POST', blockImpersonation: true, body: userIdBody },
      async (ctx): Promise<{ status: boolean }> => {
        const caller = await requireAdmin(ctx, settings, 'session:revoke')
        const target = await targetUser(ctx, settings, caller, ctx.body.userId, true)
        const count = await ctx.context.sessions.revokeForUser(target.id)
        await audit(ctx, 'sessions-revoked', caller, target.id, { count })
        return { status: true }
      },
    ),
  }
}
