import { type AuthPlugin, AuthwardError, createEndpoint, requireSession } from '@authward/core'
import type { Get, Post } from '../shared/endpoint-types'
import { withRetry } from '../shared/retry'
import { type AccountEndpoints, accountEndpoints } from './account-endpoints'
import { type AdminApiKeyEndpoints, adminApiKeyEndpoints } from './api-key-endpoints'
import { banGate } from './ban'
import { ADMIN_ERROR_CODES } from './errors'
import {
  type ImpersonationEndpoints,
  impersonationBanner,
  impersonationEndpoints,
  impersonationGuard,
} from './impersonation'
import { adminSchema } from './schema'
import { type AdminPermissionBody, adminPermissionBody } from './schemas'
import { can, endImpersonationsBy, impersonationOf, permissionsOf, type UserRow } from './service'
import { type SessionEndpoints, sessionEndpoints } from './session-endpoints'
import { checkAllowedPaths, resolveAdmin } from './settings'
import type { AdminOptions, ResolvedAdmin } from './types'
import { type UserEndpoints, userEndpoints } from './user-endpoints'

/** Events after which an admin may no longer act as anyone. */
const LOSES_ACCESS = new Set([
  'user.deleted',
  'user.erased',
  'password.reset',
  'scim.user-deactivated',
  'scim.user-removed',
])

/** Every admin route. */
export type AdminEndpoints = UserEndpoints &
  AccountEndpoints &
  SessionEndpoints &
  ImpersonationEndpoints &
  AdminApiKeyEndpoints & {
    readonly adminHasPermission: Post<
      '/admin/has-permission',
      AdminPermissionBody,
      { success: boolean }
    >
    readonly adminPermissions: Get<'/admin/permissions', undefined, AdminPermissions>
  }

/** What the signed-in user may do as an admin. */
export interface AdminPermissions {
  /** Actions by resource, such as `{ user: ['list', 'get'] }`. Empty while impersonating. */
  readonly permissions: Readonly<Record<string, readonly string[]>>
}

/** Builds `GET /admin/permissions`, so an admin screen can show only what the role allows. */
function permissionsEndpoint(settings: ResolvedAdmin): AdminEndpoints['adminPermissions'] {
  return createEndpoint(
    '/admin/permissions',
    { method: 'GET' },
    async (ctx): Promise<AdminPermissions> => {
      const { user, session } = await requireSession(ctx)
      if (await impersonationOf(ctx.context, session.id)) return { permissions: {} }
      return { permissions: permissionsOf(settings, user as unknown as UserRow) }
    },
  )
}

/** Builds `POST /admin/has-permission`, which checks whether the signed-in admin's role grants the given permissions. */
function hasPermissionEndpoint(settings: ResolvedAdmin): AdminEndpoints['adminHasPermission'] {
  return createEndpoint(
    '/admin/has-permission',
    { method: 'POST', allowImpersonation: true, body: adminPermissionBody },
    async (ctx): Promise<{ success: boolean }> => {
      const { user, session } = await requireSession(ctx)
      if (await impersonationOf(ctx.context, session.id)) return { success: false }
      return { success: can(settings, user as unknown as UserRow, ctx.body.permission) }
    },
  )
}

/** What `admin` adds to the user and the session. */
export type AdminFields = {
  readonly user: {
    role: string | null
    banned: boolean | null
    banReason: string | null
    banExpires: Date | null
  }
  /** The admin behind an impersonated session. Only on what `getSession` returns. */
  readonly session: { impersonatedBy?: string }
}

/**
 * User management for your team: list, search, create and edit users, set roles, ban,
 * set passwords, end sessions and sign in as a user to help them. Every action needs a
 * permission, is refused on a stronger admin, and lands in the audit log with the admin as
 * the actor. Impersonation is short, never extended, and cannot touch the user's password,
 * email, second factor or account.
 * @example
 * admin({ adminUserIds: [process.env.OWNER_ID], stepUpWithin: 300 })
 */
export function admin(options: AdminOptions = {}): AuthPlugin<AdminEndpoints, AdminFields> {
  const settings = resolveAdmin(options)
  return {
    id: 'admin',
    validate: (resolved) => {
      if (resolved.session.expiresIn <= 121)
        throw new AuthwardError('INVALID_OPTIONS', {
          message:
            'Invalid option session.expiresIn: the admin plugin needs more than 121 seconds.',
        })
      checkAllowedPaths(settings, resolved.plugins)
    },
    schema: adminSchema(settings.defaultRole),
    endpoints: {
      ...userEndpoints(settings),
      ...accountEndpoints(settings),
      ...sessionEndpoints(settings),
      ...impersonationEndpoints(settings),
      ...adminApiKeyEndpoints(settings),
      adminHasPermission: hasPermissionEndpoint(settings),
      adminPermissions: permissionsEndpoint(settings),
    },
    hooks: { before: [impersonationGuard(settings)], after: [impersonationBanner] },
    rateLimit: [
      { path: '/admin/impersonate-user', window: 60, max: 5 },
      { path: '/admin/set-user-password', window: 60, max: 5 },
      { path: '/admin/*', window: 60, max: 60 },
    ],
    signIn: banGate,
    async onEvent(event, context) {
      if (context && event.userId && LOSES_ACCESS.has(event.type))
        await withRetry(() => endImpersonationsBy(context, String(event.userId)))
    },
    $ERROR_CODES: ADMIN_ERROR_CODES,
  }
}
