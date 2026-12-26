import {
  AuthwardError,
  createEndpoint,
  type EndpointContext,
  isAuthwardError,
  isUniqueViolation,
} from '@authward/core'
import { parseRoles } from '../access/access'
import type { Get, Post, Status } from './endpoint-types'
import { orgError } from './errors'
import { audit } from './rows'
import {
  type CreateRoleBody,
  createRoleBody,
  type DeleteRoleBody,
  deleteRoleBody,
  type OrganizationIdQuery,
  organizationIdQuery,
  type UpdateRoleBody,
} from './schemas-more'
import {
  eq,
  type MemberAccess,
  memberAccess,
  memberCan,
  type ResolvedOrganization,
  requirePermission,
} from './service'
import type { Invitation, Member } from './types'

type Row = Record<string, unknown>

/** A role made at runtime for one organization. */
export interface CustomRole {
  readonly id: string
  readonly organizationId: string
  readonly role: string
  readonly permission: Readonly<Record<string, readonly string[]>>
  readonly createdAt: Date
}

/** What `listRoles` returns. */
export interface RoleList {
  /** Roles defined in code, the same in every organization. */
  readonly builtIn: string[]
  readonly custom: CustomRole[]
}

/** The endpoints for custom roles. */
export type RoleEndpoints = {
  readonly createRole: Post<'/organization/create-role', CreateRoleBody, CustomRole>
  readonly updateRole: Post<'/organization/update-role', UpdateRoleBody, CustomRole>
  readonly deleteRole: Post<'/organization/delete-role', DeleteRoleBody, Status>
  readonly listRoles: Get<'/organization/list-roles', OrganizationIdQuery, RoleList>
}

/** Builds {@link RoleEndpoints}. */
export function roleEndpoints(settings: ResolvedOrganization): RoleEndpoints {
  const builtIn = (role: string): boolean => Object.hasOwn(settings.roles, role)

  /** Refuses unknown permissions, and more than the member's own roles allow. */
  async function checkGrants(
    ctx: EndpointContext,
    access: MemberAccess,
    permission: CustomRole['permission'],
  ): Promise<void> {
    try {
      settings.accessControl.newRole(permission)
    } catch (error) {
      if (!isAuthwardError(error)) throw error
      throw new AuthwardError('VALIDATION_ERROR', { message: error.message })
    }
    const empty = Object.values(permission).every((actions) => actions.length === 0)
    if (!(empty || (await memberCan(ctx.context, settings, access.member, permission))))
      throw orgError('PERMISSION_DENIED')
  }

  /** Creates a custom role with a set of permissions. */
  const createRole: RoleEndpoints['createRole'] = createEndpoint(
    '/organization/create-role',
    { method: 'POST', blockImpersonation: true, body: createRoleBody },
    async (ctx): Promise<CustomRole> => {
      const access = await requirePermission(ctx, settings, ctx.body.organizationId, 'role:create')
      const organizationId = access.organization.id
      const { role, permission } = ctx.body
      const { store } = ctx.context
      if (builtIn(role) || (await store.findOne('organizationRole', eq({ organizationId, role }))))
        throw orgError('ROLE_NAME_TAKEN')
      await checkGrants(ctx, access, permission)
      const count = await store.count('organizationRole', eq({ organizationId }))
      if (count >= settings.maxCustomRoles)
        throw new AuthwardError('BAD_REQUEST', {
          message: 'This organization has the most custom roles it can have.',
        })
      const created = await store
        .create<CustomRole & Row>('organizationRole', { organizationId, role, permission })
        .catch((error: unknown) => {
          throw isUniqueViolation(error) ? orgError('ROLE_NAME_TAKEN') : error
        })
      if (!created) throw new AuthwardError('FORBIDDEN')
      await audit(ctx, 'role-created', access.user.id, { organizationId, role, permission })
      return created
    },
  )

  /** Replaces a custom role's permissions. Everyone who holds the role has the new ones at once. */
  const updateRole: RoleEndpoints['updateRole'] = createEndpoint(
    '/organization/update-role',
    { method: 'POST', blockImpersonation: true, body: createRoleBody },
    async (ctx): Promise<CustomRole> => {
      const access = await requirePermission(ctx, settings, ctx.body.organizationId, 'role:update')
      const organizationId = access.organization.id
      const { role, permission } = ctx.body
      const { store } = ctx.context
      const where = eq({ organizationId, role })
      const current = builtIn(role)
        ? null
        : await store.findOne<CustomRole & Row>('organizationRole', where)
      if (!current) throw orgError('ROLE_NOT_FOUND')
      // Taking permissions away from people who hold more than you is as off limits as giving.
      await checkGrants(ctx, access, current.permission)
      await checkGrants(ctx, access, permission)
      const updated = await store.update<CustomRole & Row>('organizationRole', where, {
        permission,
      })
      if (!updated) throw orgError('ROLE_NOT_FOUND')
      await audit(ctx, 'role-updated', access.user.id, {
        organizationId,
        role,
        from: current.permission,
        to: permission,
      })
      return updated
    },
  )

  /** Deletes a custom role that nobody holds and no pending invitation offers. */
  const deleteRole: RoleEndpoints['deleteRole'] = createEndpoint(
    '/organization/delete-role',
    { method: 'POST', body: deleteRoleBody },
    async (ctx): Promise<Status> => {
      const access = await requirePermission(ctx, settings, ctx.body.organizationId, 'role:delete')
      const organizationId = access.organization.id
      const { role } = ctx.body
      const { store } = ctx.context
      const where = eq({ organizationId, role })
      if (builtIn(role) || !(await store.findOne('organizationRole', where)))
        throw orgError('ROLE_NOT_FOUND')
      const named = { field: 'role', value: role, operator: 'contains' } as const
      const [members, invitations] = await Promise.all([
        store.findMany<Member & Row>('member', { where: [...eq({ organizationId }), named] }),
        store.findMany<Invitation & Row>('invitation', {
          where: [
            ...eq({ organizationId, status: 'pending' }),
            named,
            { field: 'expiresAt', value: ctx.context.now(), operator: 'gt' },
          ],
        }),
      ])
      if ([...members, ...invitations].some((row) => parseRoles(row.role).includes(role)))
        throw orgError('ROLE_IN_USE')
      await store.deleteMany('organizationRole', where)
      await audit(ctx, 'role-deleted', access.user.id, { organizationId, role })
      return { status: true }
    },
  )

  /** Lists the organization's roles, built-in and custom. */
  const listRoles: RoleEndpoints['listRoles'] = createEndpoint(
    '/organization/list-roles',
    { method: 'GET', query: organizationIdQuery },
    async (ctx): Promise<RoleList> => {
      const { organization } = await memberAccess(ctx, ctx.query.organizationId)
      const custom = await ctx.context.store.findMany<CustomRole & Row>('organizationRole', {
        where: eq({ organizationId: organization.id }),
        limit: settings.maxCustomRoles,
      })
      return { builtIn: Object.keys(settings.roles), custom }
    },
  )

  return { createRole, updateRole, deleteRole, listRoles }
}
