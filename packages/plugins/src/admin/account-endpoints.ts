import { applyPasswordReset, createEndpoint, deleteUserData } from '@authward/core'
import type { Post, Status } from '../shared/endpoint-types'
import { clearPendingChallenges } from './ban'
import { adminError } from './errors'
import {
  type BanUserBody,
  banUserBody,
  type SetPasswordBody,
  type SetRoleBody,
  setPasswordBody,
  setRoleBody,
  type UserIdBody,
  userIdBody,
} from './schemas'
import {
  adminUser,
  audit,
  endImpersonationsBy,
  requireAdmin,
  requireRecentProof,
  targetUser,
  type UserRow,
} from './service'
import type { AdminUser, ResolvedAdmin } from './types'
import { checkAssignable } from './user-endpoints'

/** The admin routes that change roles, bans, passwords and remove users. */
export type AccountEndpoints = {
  readonly setRole: Post<'/admin/set-role', SetRoleBody, { user: AdminUser }>
  readonly banUser: Post<'/admin/ban-user', BanUserBody, { user: AdminUser }>
  readonly unbanUser: Post<'/admin/unban-user', UserIdBody, { user: AdminUser }>
  readonly setUserPassword: Post<'/admin/set-user-password', SetPasswordBody, Status>
  readonly removeUser: Post<'/admin/remove-user', UserIdBody, Status>
}

const byId = (id: string) => [{ field: 'id', value: id }]

/** Builds the admin routes that change roles, bans, passwords and remove users. */
export function accountEndpoints(settings: ResolvedAdmin): AccountEndpoints {
  return {
    /** Sets a user's role. */
    setRole: createEndpoint(
      '/admin/set-role',
      { method: 'POST', blockImpersonation: true, body: setRoleBody },
      async (ctx): Promise<{ user: AdminUser }> => {
        const caller = await requireAdmin(ctx, settings, 'user:set-role')
        await requireRecentProof(ctx, settings, caller)
        const target = await targetUser(ctx, settings, caller, ctx.body.userId, true)
        const role = checkAssignable(settings, caller, ctx.body.role)
        const updated = await ctx.context.store.update<UserRow>('user', byId(target.id), { role })
        if (!updated) throw adminError('ADMIN_USER_NOT_FOUND')
        await endImpersonationsBy(ctx.context, target.id)
        await audit(ctx, 'role-changed', caller, target.id, { from: target.role ?? null, to: role })
        return { user: adminUser(ctx.context, updated) }
      },
    ),
    /** Bans a user, with an optional reason and expiry, and ends all of their sessions. */
    banUser: createEndpoint(
      '/admin/ban-user',
      { method: 'POST', blockImpersonation: true, body: banUserBody },
      async (ctx): Promise<{ user: AdminUser }> => {
        const caller = await requireAdmin(ctx, settings, 'user:ban')
        const target = await targetUser(ctx, settings, caller, ctx.body.userId, true)
        const { banExpiresIn, banReason } = ctx.body
        const banExpires =
          banExpiresIn === undefined
            ? null
            : new Date(ctx.context.now().getTime() + banExpiresIn * 1000)
        const updated = await ctx.context.store.update<UserRow>('user', byId(target.id), {
          banned: true,
          banReason: banReason ?? null,
          banExpires,
        })
        if (!updated) throw adminError('ADMIN_USER_NOT_FOUND')
        const revoked = await ctx.context.sessions.revokeForUser(target.id)
        await endImpersonationsBy(ctx.context, target.id)
        await clearPendingChallenges(ctx.context, target.id)
        await audit(ctx, 'user-banned', caller, target.id, {
          ...(banReason ? { reason: banReason } : {}),
          expires: banExpires?.toISOString() ?? null,
          sessionsRevoked: revoked,
        })
        return { user: adminUser(ctx.context, updated) }
      },
    ),
    /** Lifts a ban. */
    unbanUser: createEndpoint(
      '/admin/unban-user',
      { method: 'POST', blockImpersonation: true, body: userIdBody },
      async (ctx): Promise<{ user: AdminUser }> => {
        const caller = await requireAdmin(ctx, settings, 'user:ban')
        const target = await targetUser(ctx, settings, caller, ctx.body.userId, true)
        const updated = await ctx.context.store.update<UserRow>('user', byId(target.id), {
          banned: false,
          banReason: null,
          banExpires: null,
        })
        if (!updated) throw adminError('ADMIN_USER_NOT_FOUND')
        await audit(ctx, 'user-unbanned', caller, target.id)
        return { user: adminUser(ctx.context, updated) }
      },
    ),
    /** Sets a new password for a user and ends all of their sessions. */
    setUserPassword: createEndpoint(
      '/admin/set-user-password',
      { method: 'POST', blockImpersonation: true, body: setPasswordBody },
      async (ctx): Promise<{ status: boolean }> => {
        const caller = await requireAdmin(ctx, settings, 'user:set-password')
        await requireRecentProof(ctx, settings, caller)
        const target = await targetUser(ctx, settings, caller, ctx.body.userId, true)
        await applyPasswordReset(ctx, target, ctx.body.newPassword, async () => true, {
          actorId: caller.user.id,
          rememberDevice: false,
        })
        const revoked = await ctx.context.sessions.revokeForUser(target.id)
        await clearPendingChallenges(ctx.context, target.id)
        await audit(ctx, 'password-set', caller, target.id, { sessionsRevoked: revoked })
        return { status: true }
      },
    ),
    /** Deletes a user and everything that belongs to them. */
    removeUser: createEndpoint(
      '/admin/remove-user',
      { method: 'POST', blockImpersonation: true, body: userIdBody },
      async (ctx): Promise<{ status: boolean }> => {
        const caller = await requireAdmin(ctx, settings, 'user:delete')
        await requireRecentProof(ctx, settings, caller)
        const target = await targetUser(ctx, settings, caller, ctx.body.userId, true)
        // Said before, while the audit log can still be told to forget the email. That it
        // happened is `user.deleted`, with the admin as the actor.
        await audit(ctx, 'user-removal-requested', caller, target.id, { email: target.email })
        await deleteUserData(ctx, target, { actorId: caller.user.id })
        return { status: true }
      },
    ),
  }
}
