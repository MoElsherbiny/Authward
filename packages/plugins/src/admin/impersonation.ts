import {
  type AfterHook,
  type BeforeHook,
  clearSessionCookies,
  createEndpoint,
  getCurrentSession,
  type HookContext,
  mayHoldSession,
  type PluginHook,
  rotateSession,
  sessionMeta,
  setSessionCookie,
} from '@authward/core'
import type { Post, Status } from '../shared/endpoint-types'
import { adminError } from './errors'
import { type UserIdBody, userIdBody } from './schemas'
import {
  adminUser,
  audit,
  coversRoles,
  impersonationOf,
  isPrivileged,
  requireAdmin,
  requireRecentProof,
  rolesOf,
  targetUser,
} from './service'
import type { AdminUser, ResolvedAdmin } from './types'

/** The impersonation routes. */
export type ImpersonationEndpoints = {
  readonly impersonateUser: Post<'/admin/impersonate-user', UserIdBody, { user: AdminUser }>
  readonly stopImpersonating: Post<'/admin/stop-impersonating', Record<string, never>, Status>
}

const noHeaders = (): void => undefined
const sessionOf = (ctx: HookContext) =>
  getCurrentSession(
    { ...ctx, setHeader: noHeaders },
    // The renewed cookie could not be sent from here, so leave the session as it is.
    { disableCookieCache: true, disableRefresh: true },
  )

/**
 * Seconds an impersonation lasts: always over a minute less than a normal session, because
 * only sessions made shorter than `session.expiresIn` are never extended.
 */
const impersonationLength = (settings: ResolvedAdmin, expiresIn: number): number =>
  Math.min(settings.impersonationSeconds, expiresIn - 61)

/** Builds the routes to start and stop acting as another user. */
export function impersonationEndpoints(settings: ResolvedAdmin): ImpersonationEndpoints {
  return {
    /** Starts a session as another user, for support. The session is short-lived and recorded. */
    impersonateUser: createEndpoint(
      '/admin/impersonate-user',
      { method: 'POST', blockImpersonation: true, body: userIdBody },
      async (ctx): Promise<{ user: AdminUser }> => {
        const caller = await requireAdmin(ctx, settings, 'user:impersonate')
        await requireRecentProof(ctx, settings, caller)
        const target = await targetUser(ctx, settings, caller, ctx.body.userId, true)
        // Banned, or turned off by their company's directory: nobody opens a session as them.
        if (!(await mayHoldSession(ctx, target.id))) throw adminError('ADMIN_PERMISSION_DENIED')
        if (!settings.allowImpersonatingAdmins && isPrivileged(settings, target))
          throw adminError('CANNOT_IMPERSONATE_ADMIN')
        if (!coversRoles(settings, caller.user, rolesOf(settings, target)))
          throw adminError('ADMIN_PERMISSION_DENIED')
        const { session, token } = await ctx.context.sessions.create(target.id, sessionMeta(ctx), {
          expiresIn: impersonationLength(settings, ctx.context.resolved.session.expiresIn),
        })
        await ctx.context.store.create('impersonation', {
          sessionId: session.id,
          adminId: caller.user.id,
          adminSessionId: caller.session.id,
          userId: target.id,
          expiresAt: session.expiresAt,
        })
        await audit(ctx, 'impersonation-started', caller, target.id, {
          expires: session.expiresAt.toISOString(),
        })
        await setSessionCookie(ctx, token, session.expiresAt)
        return { user: adminUser(ctx.context, target) }
      },
    ),
    /** Ends an impersonation session and returns to the admin's own session. */
    stopImpersonating: createEndpoint(
      '/admin/stop-impersonating',
      { method: 'POST', allowImpersonation: true },
      async (ctx): Promise<{ status: boolean }> => {
        const current = await getCurrentSession(ctx, { disableCookieCache: true })
        const row = current ? await impersonationOf(ctx.context, current.session.id) : null
        if (!current || !row) throw adminError('NOT_IMPERSONATING')
        const live = await ctx.context.sessions.findById(row.sessionId)
        if (live) await ctx.context.sessions.revoke(live)
        await ctx.context.store.deleteMany('impersonation', [{ field: 'id', value: row.id }])
        const back = row.adminSessionId ? await rotateSession(ctx, row.adminSessionId) : null
        if (!back) clearSessionCookies(ctx)
        const actor = { user: { id: row.adminId }, session: current.session }
        await audit(ctx, 'impersonation-stopped', actor, row.userId, { restored: back !== null })
        return { status: true }
      },
    ),
  }
}

/**
 * While an admin acts as a user, refuses every change outside the allowed routes: no new
 * password, email, second factor, passkey, linked account or deletion in the user's name.
 */
export function impersonationGuard(settings: ResolvedAdmin): PluginHook<BeforeHook> {
  return {
    matcher: (ctx) =>
      ctx.config.blockImpersonation === true ||
      (ctx.method !== 'GET' &&
        ctx.config.allowImpersonation !== true &&
        !settings.impersonationAllowedPaths.has(ctx.path)),
    handler: async (ctx) => {
      const current = await sessionOf(ctx)
      if (current && (await impersonationOf(ctx.context, current.session.id)))
        throw adminError('IMPERSONATION_FORBIDDEN')
      return undefined
    },
  }
}

/** Adds `impersonatedBy` to `/get-session` so the app can show a banner. */
export const impersonationBanner: PluginHook<AfterHook> = {
  matcher: (ctx) => ctx.path === '/get-session',
  handler: async (ctx) => {
    const result = ctx.result as { session?: { id?: unknown } } | null
    const session = result?.session
    if (!result || typeof session?.id !== 'string') return undefined
    const row = await impersonationOf(ctx.context, session.id)
    if (!row) return undefined
    return { ...result, session: { ...session, impersonatedBy: row.adminId } }
  },
}
