import {
  type AuthContext,
  AuthwardError,
  clientIpOf,
  type EndpointContext,
  requireSession,
  type SessionData,
} from '@authward/core'
import { hasPermission, type PermissionRequest, parseRoles, type Role } from '../access/access'
import { eq } from '../shared/endpoint-types'
import { orgError } from './errors'
import { ipInRange } from './ip-range'
import { organizationGuard } from './registry'
import type { ResolvedOrganization } from './settings'
import type { Member, Organization } from './types'

export { eq } from '../shared/endpoint-types'
export { type ResolvedOrganization, resolveOrganization } from './settings'

/** Built-in roles plus the organization's custom roles. */
export async function rolesFor(
  context: AuthContext,
  settings: ResolvedOrganization,
  organizationId: string,
): Promise<Record<string, Pick<Role, 'statements'>>> {
  const rows = await context.store.findMany<{ role: string; permission: Role['statements'] }>(
    'organizationRole',
    { where: eq({ organizationId }) },
  )
  const custom = Object.fromEntries(rows.map((row) => [row.role, { statements: row.permission }]))
  return { ...custom, ...settings.roles }
}

/** The member row of a user, or null. */
export function findMember(
  context: AuthContext,
  organizationId: string,
  userId: string,
): Promise<Member | null> {
  return context.store.findOne<Member & Record<string, unknown>>(
    'member',
    eq({ organizationId, userId }),
  )
}

/** The organization the session has open, if any. */
export async function activeIds(
  context: AuthContext,
  sessionId: string,
): Promise<{ organizationId: string | null; teamId: string | null }> {
  const row = await context.store.findOne<{ organizationId: string | null; teamId: string | null }>(
    'activeOrganization',
    eq({ sessionId }),
  )
  return { organizationId: row?.organizationId ?? null, teamId: row?.teamId ?? null }
}

/** What a member-only endpoint knows once the checks pass. */
export interface MemberAccess extends SessionData {
  readonly organization: Organization
  readonly member: Member
}

/**
 * Loads the organization for a signed-in member and runs its security settings. A user
 * who is not a member gets ORGANIZATION_NOT_FOUND, so ids of other tenants reveal nothing.
 */
export async function memberAccess(
  ctx: EndpointContext,
  organizationId: string | undefined,
): Promise<MemberAccess> {
  const data = await requireSession(ctx)
  const { context } = ctx
  const id = organizationId ?? (await activeIds(context, data.session.id)).organizationId
  if (!id)
    throw new AuthwardError('BAD_REQUEST', {
      message: 'Give organizationId or open an organization first.',
    })
  const organization = await context.store.findOne<Organization & Record<string, unknown>>(
    'organization',
    eq({ id }),
  )
  const member = organization ? await findMember(context, id, data.user.id) : null
  if (!organization || !member) throw orgError('ORGANIZATION_NOT_FOUND')
  checkSecurity(ctx, organization, data)
  const access = { ...data, organization, member }
  await organizationGuard(context)?.open(context, access)
  return access
}

/** Runs the organization's security settings: two-factor, IP allow-list and session age. */
export function checkSecurity(
  ctx: EndpointContext,
  organization: Organization,
  data: SessionData,
): void {
  const rules = organization.settings
  if (!rules) return
  const user = data.user as SessionData['user'] & { twoFactorEnabled?: boolean }
  if (rules.requireTwoFactor && user.twoFactorEnabled !== true)
    throw orgError('ORGANIZATION_TWO_FACTOR_REQUIRED')
  if (rules.ipAllowList && rules.ipAllowList.length > 0) {
    const ip = clientIpOf(ctx)
    if (!ip || !rules.ipAllowList.some((range) => ipInRange(ip, range)))
      throw orgError('ORGANIZATION_IP_NOT_ALLOWED')
  }
  const age = ctx.context.now().getTime() - data.session.createdAt.getTime()
  if (rules.maxSessionAge !== undefined && age > rules.maxSessionAge * 1000)
    throw orgError('ORGANIZATION_SESSION_TOO_OLD')
}

/** Whether a member's roles allow `permission`, custom roles included. */
export async function memberCan(
  context: AuthContext,
  settings: ResolvedOrganization,
  member: Member,
  permission: PermissionRequest,
): Promise<boolean> {
  const roleMap = await rolesFor(context, settings, member.organizationId)
  return hasPermission({ roles: member.role, permission, roleMap })
}

/** {@link memberAccess}, then refuses unless the member's roles allow `permission`. */
export async function requirePermission(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  organizationId: string | undefined,
  permission: PermissionRequest,
): Promise<MemberAccess> {
  const access = await memberAccess(ctx, organizationId)
  if (!(await memberCan(ctx.context, settings, access.member, permission)))
    throw orgError('PERMISSION_DENIED')
  return access
}

/** The organization as a member sees it: its security settings only with `organization:update`. */
export function visibleTo(organization: Organization, mayUpdate: boolean): Organization {
  return mayUpdate ? organization : { ...organization, settings: null }
}

/** Whether a role list includes the creator role, which only owners may hand out. */
export function isOwner(settings: ResolvedOrganization, role: string): boolean {
  return parseRoles(role).includes(settings.creatorRole)
}

function roleGrants(
  roleMap: Readonly<Record<string, Pick<Role, 'statements'>>>,
  roles: readonly string[],
): Set<string> {
  const pairs = new Set<string>()
  for (const name of roles) {
    const role = Object.hasOwn(roleMap, name) ? roleMap[name] : undefined
    for (const [resource, actions] of Object.entries(role?.statements ?? {}))
      for (const action of (actions as readonly string[] | undefined) ?? [])
        pairs.add(`${resource}:${action}`)
  }
  return pairs
}

/** Whether `actorMember` already holds every `resource:action` granted by `roles`. */
export async function coversOrgRoles(
  context: AuthContext,
  settings: ResolvedOrganization,
  organizationId: string,
  actorMember: Member,
  roles: string | readonly string[],
): Promise<boolean> {
  const roleMap = await rolesFor(context, settings, organizationId)
  const mine = roleGrants(roleMap, parseRoles(actorMember.role))
  const wanted = typeof roles === 'string' ? parseRoles(roles) : roles
  return [...roleGrants(roleMap, wanted)].every((pair) => mine.has(pair))
}

/** Refuses role names the organization doesn't know. */
export async function checkRoles(
  context: AuthContext,
  settings: ResolvedOrganization,
  organizationId: string,
  role: string,
): Promise<string> {
  const known = await rolesFor(context, settings, organizationId)
  const roles = parseRoles(role)
  if (roles.length === 0 || roles.some((name) => !Object.hasOwn(known, name)))
    throw orgError('ROLE_NOT_FOUND')
  return roles.join(',')
}
