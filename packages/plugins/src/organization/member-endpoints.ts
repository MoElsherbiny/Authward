import { createEndpoint, type EndpointContext, type User } from '@authward/core'
import type { PermissionRequest } from '../access/access'
import type { Page } from '../shared/page'
import type { Get, Post, Status } from './endpoint-types'
import { orgError } from './errors'
import { membersPage } from './member-list'
import { ownerCount, withOrganization } from './membership'
import { requireProof } from './proof'
import { audit, removeMembership } from './rows'
import {
  type HasPermissionBody,
  hasPermissionBody,
  type ListMembersQuery,
  listMembersQuery,
  type OrganizationIdBody,
  organizationIdBody,
  type RemoveMemberBody,
  removeMemberBody,
  type UpdateMemberRoleBody,
  updateMemberRoleBody,
} from './schemas'
import {
  checkRoles,
  coversOrgRoles,
  eq,
  isOwner,
  type MemberAccess,
  memberAccess,
  memberCan,
  type ResolvedOrganization,
  requirePermission,
} from './service'
import type { Member, MemberWithUser } from './types'

type Row = Record<string, unknown>

/** The endpoints for the people in an organization. */
export type MemberEndpoints = {
  readonly listMembers: Get<'/organization/list-members', ListMembersQuery, Page<MemberWithUser>>
  readonly getActiveMember: Get<'/organization/get-active-member', undefined, Member>
  readonly removeMember: Post<'/organization/remove-member', RemoveMemberBody, Status>
  readonly updateMemberRole: Post<'/organization/update-member-role', UpdateMemberRoleBody, Member>
  readonly leaveOrganization: Post<'/organization/leave', OrganizationIdBody, Status>
  readonly hasPermission: Post<
    '/organization/has-permission',
    HasPermissionBody,
    { success: boolean }
  >
}

/** Finds a member of this organization by member id or email. Other tenants' ids miss. */
async function findTarget(ctx: EndpointContext, organizationId: string, key: string) {
  const { store } = ctx.context
  if (key.includes('@')) {
    const user = await store.findOne<User & Row>('user', eq({ email: key.toLowerCase() }))
    return user
      ? store.findOne<Member & Row>('member', eq({ organizationId, userId: user.id }))
      : null
  }
  return store.findOne<Member & Row>('member', eq({ organizationId, id: key }))
}

/**
 * Whether a member may act on another: owners only by owners, and never on someone whose
 * roles grant more than their own.
 */
async function checkTarget(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  access: MemberAccess,
  target: Member,
): Promise<void> {
  const id = access.organization.id
  const allowed =
    (!isOwner(settings, target.role) || isOwner(settings, access.member.role)) &&
    (await coversOrgRoles(ctx.context, settings, id, access.member, target.role))
  if (!allowed) throw orgError('PERMISSION_DENIED')
}

/** Nobody changes their own role. The last owner is told why theirs has to stay. */
async function selfChange(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  self: Member,
): Promise<Error> {
  const owners = await ownerCount(ctx.context.store, settings, self.organizationId)
  return orgError(isOwner(settings, self.role) && owners <= 1 ? 'LAST_OWNER' : 'PERMISSION_DENIED')
}

/** Writes a member's new role. The last owner keeps theirs, even when two change at once. */
function changeRole(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  target: Member,
  role: string,
): Promise<Member> {
  const { organizationId } = target
  return withOrganization(ctx.context, organizationId, async (store) => {
    const where = eq({ id: target.id, organizationId })
    const current = await store.findOne<Member & Row>('member', where)
    if (!current) throw orgError('MEMBER_NOT_FOUND')
    const losesOwner = isOwner(settings, current.role) && !isOwner(settings, role)
    if (losesOwner && (await ownerCount(store, settings, organizationId)) <= 1)
      throw orgError('LAST_OWNER')
    const updated = await store.update<Member & Row>('member', where, { role })
    if (!updated) throw orgError('MEMBER_NOT_FOUND')
    return updated
  })
}

async function leave(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  access: MemberAccess,
): Promise<Status> {
  await removeMembership(ctx.context, settings, access.organization.id, access.user.id)
  await audit(ctx, 'member-left', access.user.id, { organizationId: access.organization.id })
  return { status: true }
}

/** Builds the endpoints for the people in an organization. */
export function memberEndpoints(settings: ResolvedOrganization): MemberEndpoints {
  /** Lists an organization's members a page at a time, by name, email or role if you ask. */
  const listMembers: MemberEndpoints['listMembers'] = createEndpoint(
    '/organization/list-members',
    { method: 'GET', query: listMembersQuery },
    async (ctx): Promise<Page<MemberWithUser>> => {
      const { organization } = await memberAccess(ctx, ctx.query.organizationId)
      return membersPage(ctx.context, organization.id, ctx.query)
    },
  )

  /** Returns the signed-in user's membership in the active organization. */
  const getActiveMember: MemberEndpoints['getActiveMember'] = createEndpoint(
    '/organization/get-active-member',
    { method: 'GET' },
    async (ctx): Promise<Member> => (await memberAccess(ctx, undefined)).member,
  )

  /** Removes a member from the organization. */
  const removeMember: MemberEndpoints['removeMember'] = createEndpoint(
    '/organization/remove-member',
    { method: 'POST', body: removeMemberBody },
    async (ctx): Promise<Status> => {
      const access = await memberAccess(ctx, ctx.body.organizationId)
      const target = await findTarget(ctx, access.organization.id, ctx.body.memberIdOrEmail)
      if (!target) throw orgError('MEMBER_NOT_FOUND')
      if (target.userId === access.user.id) return leave(ctx, settings, access)
      if (!(await memberCan(ctx.context, settings, access.member, 'member:delete')))
        throw orgError('PERMISSION_DENIED')
      await checkTarget(ctx, settings, access, target)
      await removeMembership(ctx.context, settings, access.organization.id, target.userId)
      await audit(
        ctx,
        'member-removed',
        access.user.id,
        { organizationId: access.organization.id, role: target.role },
        target.userId,
      )
      return { status: true }
    },
  )

  /** Changes a member's role. */
  const updateMemberRole: MemberEndpoints['updateMemberRole'] = createEndpoint(
    '/organization/update-member-role',
    { method: 'POST', blockImpersonation: true, body: updateMemberRoleBody },
    async (ctx): Promise<Member> => {
      const access = await requirePermission(
        ctx,
        settings,
        ctx.body.organizationId,
        'member:update',
      )
      const id = access.organization.id
      const target = await findTarget(ctx, id, ctx.body.memberId)
      if (!target) throw orgError('MEMBER_NOT_FOUND')
      const role = await checkRoles(ctx.context, settings, id, ctx.body.role)
      const grantsOwner = isOwner(settings, role)
      if (grantsOwner && !isOwner(settings, access.member.role)) throw orgError('PERMISSION_DENIED')
      if (target.userId === access.user.id) throw await selfChange(ctx, settings, target)
      await checkTarget(ctx, settings, access, target)
      if (!(await coversOrgRoles(ctx.context, settings, id, access.member, role)))
        throw orgError('PERMISSION_DENIED')
      if (grantsOwner && !isOwner(settings, target.role)) await requireProof(ctx, settings, access)
      const updated = await changeRole(ctx, settings, target, role)
      await audit(
        ctx,
        'member-role-changed',
        access.user.id,
        { organizationId: id, from: target.role, to: role },
        target.userId,
      )
      return updated
    },
  )

  /** Leaves the organization. */
  const leaveOrganization: MemberEndpoints['leaveOrganization'] = createEndpoint(
    '/organization/leave',
    { method: 'POST', body: organizationIdBody },
    async (ctx): Promise<Status> =>
      leave(ctx, settings, await memberAccess(ctx, ctx.body.organizationId)),
  )

  /** Checks whether the signed-in member's role grants the given permissions. */
  const hasPermission: MemberEndpoints['hasPermission'] = createEndpoint(
    '/organization/has-permission',
    { method: 'POST', allowImpersonation: true, body: hasPermissionBody },
    async (ctx): Promise<{ success: boolean }> => {
      const { member } = await memberAccess(ctx, ctx.body.organizationId)
      const permission = ctx.body.permission as PermissionRequest
      return { success: await memberCan(ctx.context, settings, member, permission) }
    },
  )

  return {
    listMembers,
    getActiveMember,
    removeMember,
    updateMemberRole,
    leaveOrganization,
    hasPermission,
  }
}
