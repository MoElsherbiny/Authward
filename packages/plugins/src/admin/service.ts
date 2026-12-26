import {
  type AuthContext,
  AuthwardError,
  type EndpointContext,
  emitEvent,
  findUserById,
  type PublicSession,
  requireSession,
  steppedUpWithin,
  toPublicRecord,
  type User,
} from '@authward/core'
import { hasPermission, type PermissionRequest, parseRoles } from '../access/access'
import { pluginError } from '../shared/errors'
import { adminStatements } from './access'
import { adminError } from './errors'
import type { AdminUser, ResolvedAdmin } from './types'

/** A user row with the admin fields. */
export type UserRow = User & Record<string, unknown>

/** The signed-in admin and their session. */
export interface AdminCaller {
  readonly user: UserRow
  readonly session: PublicSession
}

/** The impersonation record for a session, when an admin started it as another user. */
export interface ImpersonationRow extends Record<string, unknown> {
  readonly id: string
  readonly sessionId: string
  readonly adminId: string
  readonly adminSessionId: string | null
  readonly userId: string
  readonly expiresAt: Date
}

/** The roles of a user, the default role when none is stored. */
export function rolesOf(settings: ResolvedAdmin, user: UserRow): string[] {
  const role = typeof user.role === 'string' && user.role !== '' ? user.role : settings.defaultRole
  return parseRoles(role)
}

/** Whether the user may do this. Listed `adminUserIds` may do everything. */
export function can(
  settings: ResolvedAdmin,
  user: UserRow,
  permission: PermissionRequest,
): boolean {
  if (settings.adminUserIds.has(user.id)) return true
  return hasPermission({ roles: rolesOf(settings, user), permission, roleMap: settings.roles })
}

/** Every `resource:action` pair the given roles grant. */
function grantsOf(settings: ResolvedAdmin, roles: readonly string[]): Set<string> {
  const pairs = new Set<string>()
  for (const name of roles) {
    const role = Object.hasOwn(settings.roles, name) ? settings.roles[name] : undefined
    for (const [resource, actions] of Object.entries(role?.statements ?? {}))
      for (const action of (actions as readonly string[] | undefined) ?? [])
        pairs.add(`${resource}:${action}`)
  }
  return pairs
}

/** Every permission the user holds, as `{ user: ['list', 'get'] }`. */
export function permissionsOf(settings: ResolvedAdmin, user: UserRow): Record<string, string[]> {
  if (settings.adminUserIds.has(user.id))
    return Object.fromEntries(
      Object.entries(adminStatements).map(([resource, actions]) => [resource, [...actions]]),
    )
  const held: Record<string, string[]> = {}
  for (const pair of grantsOf(settings, rolesOf(settings, user))) {
    const at = pair.lastIndexOf(':')
    const actions = held[pair.slice(0, at)] ?? []
    held[pair.slice(0, at)] = [...actions, pair.slice(at + 1)]
  }
  return held
}

/** Whether the actor holds every permission the given roles grant, so no one gains power. */
export function coversRoles(
  settings: ResolvedAdmin,
  actor: UserRow,
  roles: readonly string[],
): boolean {
  if (settings.adminUserIds.has(actor.id)) return true
  const mine = grantsOf(settings, rolesOf(settings, actor))
  return [...grantsOf(settings, roles)].every((pair) => mine.has(pair))
}

/** Whether the target holds any admin permission. */
export function isPrivileged(settings: ResolvedAdmin, target: UserRow): boolean {
  return (
    settings.adminUserIds.has(target.id) || grantsOf(settings, rolesOf(settings, target)).size > 0
  )
}

/**
 * The impersonation record of a session, or `null`. A record past its end still counts: while
 * its session is alive, that session must never turn into an ordinary one.
 */
export async function impersonationOf(
  context: AuthContext,
  sessionId: string,
): Promise<ImpersonationRow | null> {
  return context.store.findOne<ImpersonationRow>('impersonation', [
    { field: 'sessionId', value: sessionId },
  ])
}

/** Ends every impersonation an admin started, when they lose the right to act as others. */
export async function endImpersonationsBy(context: AuthContext, adminId: string): Promise<void> {
  const mine = [{ field: 'adminId', value: adminId }]
  const rows = await context.store.findMany<ImpersonationRow>('impersonation', { where: mine })
  for (const row of rows) {
    const live = await context.sessions.findById(row.sessionId)
    if (live) await context.sessions.revoke(live)
  }
  await context.store.deleteMany('impersonation', mine)
}

/**
 * The signed-in admin, refused when they lack the permission or are impersonating someone.
 * @throws AuthwardError UNAUTHORIZED, ADMIN_PERMISSION_DENIED or IMPERSONATION_FORBIDDEN
 */
export async function requireAdmin(
  ctx: EndpointContext,
  settings: ResolvedAdmin,
  permission: PermissionRequest,
): Promise<AdminCaller> {
  const { user, session } = await requireSession(ctx)
  const row = user as unknown as UserRow
  if (await impersonationOf(ctx.context, session.id)) throw adminError('IMPERSONATION_FORBIDDEN')
  if (!can(settings, row, permission)) throw adminError('ADMIN_PERMISSION_DENIED')
  return { user: row, session }
}

/**
 * For risky actions: the admin passed a second-factor check recently, when `stepUpWithin`
 * is set, or else signed in within `session.freshAge`.
 * @throws AuthwardError STEP_UP_REQUIRED or SESSION_NOT_FRESH
 */
export async function requireRecentProof(
  ctx: EndpointContext,
  settings: ResolvedAdmin,
  caller: AdminCaller,
): Promise<void> {
  if (settings.stepUpWithin !== false) {
    if (!(await steppedUpWithin(ctx, caller.session.id, settings.stepUpWithin)))
      throw pluginError('STEP_UP_REQUIRED')
    return
  }
  const age = (ctx.context.now().getTime() - caller.session.createdAt.getTime()) / 1000
  if (age > ctx.context.resolved.session.freshAge) throw new AuthwardError('SESSION_NOT_FRESH')
}

/**
 * Finds the user an action is for and checks the admin may act on them: never on a user
 * whose roles grant more than the admin's, and never on themselves when `notSelf` is set.
 * @throws AuthwardError ADMIN_USER_NOT_FOUND, CANNOT_ACT_ON_SELF or ADMIN_PERMISSION_DENIED
 */
export async function targetUser(
  ctx: EndpointContext,
  settings: ResolvedAdmin,
  caller: AdminCaller,
  userId: string,
  notSelf = false,
): Promise<UserRow> {
  const target = await findUserById(ctx.context.store, userId)
  if (!target) throw adminError('ADMIN_USER_NOT_FOUND')
  if (target.id === caller.user.id) {
    if (notSelf) throw adminError('CANNOT_ACT_ON_SELF')
    return target
  }
  if (settings.adminUserIds.has(target.id) && !settings.adminUserIds.has(caller.user.id))
    throw adminError('ADMIN_PERMISSION_DENIED')
  if (!coversRoles(settings, caller.user, rolesOf(settings, target)))
    throw adminError('ADMIN_PERMISSION_DENIED')
  return target
}

/** A user without hidden fields, as the admin API shows it. */
export function adminUser(context: AuthContext, row: UserRow): AdminUser {
  const model = context.schema.user
  const record = model ? toPublicRecord(model, row) : row
  return {
    role: null,
    banned: null,
    banReason: null,
    banExpires: null,
    ...record,
  } as AdminUser
}

/** Records an admin action on a user, with the admin as the actor. */
export function audit(
  ctx: EndpointContext,
  type: string,
  caller: { readonly user: { readonly id: string }; readonly session: { readonly id: string } },
  userId: string,
  detail?: Record<string, unknown>,
): Promise<void> {
  return emitEvent(ctx, {
    type: `admin.${type}`,
    userId,
    actorId: caller.user.id,
    sessionId: caller.session.id,
    ...(detail ? { detail } : {}),
  })
}
