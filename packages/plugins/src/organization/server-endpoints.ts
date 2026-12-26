import { AuthwardError, createEndpoint, emitEvent, type User } from '@authward/core'
import type { Get, Post } from './endpoint-types'
import { orgError } from './errors'
import { membersPage } from './member-list'
import { joinOrganization, withOrganization } from './membership'
import { checkNewSettings } from './org-changes'
import { audit, findOrganization } from './rows'
import {
  type AddMemberBody,
  addMemberBody,
  type FullOrganizationQuery,
  fullOrganizationQuery,
  type ServerSettingsBody,
  serverSettingsBody,
  type TransferOwnershipBody,
  transferOwnershipBody,
} from './schemas'
import {
  checkRoles,
  eq,
  isOwner,
  memberAccess,
  memberCan,
  type ResolvedOrganization,
  visibleTo,
} from './service'
import type { Invitation, Member, MemberWithUser, Organization, Team } from './types'

type Row = Record<string, unknown>

/** An organization with its members, pending invitations and teams. */
export interface FullOrganization extends Organization {
  /** The first 100 members. Use `listMembers` to page through more. */
  readonly members: MemberWithUser[]
  /** The first 100 pending invitations, for people with `invitation:create`; empty for others. */
  readonly invitations: Invitation[]
  readonly teams: Team[]
}

/** The endpoint that loads a whole organization, and the server-only setup endpoints. */
export type OrganizationServerEndpoints = {
  readonly getFullOrganization: Get<
    '/organization/get-full-organization',
    FullOrganizationQuery,
    FullOrganization
  >
  readonly setOrganizationSettings: Post<
    '/organization/set-settings',
    ServerSettingsBody,
    Organization,
    true
  >
  readonly addMember: Post<'/organization/add-member', AddMemberBody, Member, true>
  readonly transferOwnership: Post<
    '/organization/transfer-ownership',
    TransferOwnershipBody,
    Member,
    true
  >
}

/** Builds {@link OrganizationServerEndpoints}. */
export function organizationServerEndpoints(
  settings: ResolvedOrganization,
): OrganizationServerEndpoints {
  /** Returns an organization with its members, invitations and teams. */
  const getFullOrganization: OrganizationServerEndpoints['getFullOrganization'] = createEndpoint(
    '/organization/get-full-organization',
    { method: 'GET', query: fullOrganizationQuery },
    async (ctx): Promise<FullOrganization> => {
      const { organizationId, organizationSlug } = ctx.query
      const bySlug =
        organizationId === undefined && organizationSlug
          ? await findOrganization(ctx.context, { slug: organizationSlug })
          : null
      if (organizationSlug && !organizationId && !bySlug) throw orgError('ORGANIZATION_NOT_FOUND')
      const access = await memberAccess(ctx, organizationId ?? bySlug?.id)
      const { organization, member } = access
      const { context } = ctx
      const where = eq({ organizationId: organization.id })
      const [members, teams, mayInvite, mayUpdate] = await Promise.all([
        membersPage(context, organization.id),
        context.store.findMany<Team & Row>('team', { where, limit: settings.maxTeams }),
        memberCan(context, settings, member, 'invitation:create'),
        memberCan(context, settings, member, 'organization:update'),
      ])
      const invitations = mayInvite
        ? await context.store.findMany<Invitation & Row>('invitation', {
            where: [...where, { field: 'status', value: 'pending' }],
            sortBy: { field: 'createdAt', direction: 'desc' },
            limit: 100,
          })
        : []
      return { ...visibleTo(organization, mayUpdate), members: members.items, invitations, teams }
    },
  )

  /** Server only: security settings and the auto-join domain, which no member can set. */
  const setOrganizationSettings: OrganizationServerEndpoints['setOrganizationSettings'] =
    createEndpoint(
      '/organization/set-settings',
      { method: 'POST', body: serverSettingsBody, serverOnly: true },
      async (ctx): Promise<Organization> => {
        const { organizationId, settings: next, autoJoinDomain } = ctx.body
        const current = await findOrganization(ctx.context, { id: organizationId })
        if (!current) throw orgError('ORGANIZATION_NOT_FOUND')
        const merged = { ...current.settings, ...next }
        if (next !== undefined) await checkNewSettings(ctx, current, merged)
        const update = {
          ...(next === undefined ? {} : { settings: merged }),
          ...(autoJoinDomain === undefined ? {} : { autoJoinDomain }),
        }
        const updated = await ctx.context.store.update<Organization & Row>(
          'organization',
          eq({ id: organizationId }),
          update,
        )
        if (!updated) throw orgError('ORGANIZATION_NOT_FOUND')
        // The change comes from your server, so it has no actor.
        await emitEvent(ctx, {
          type: 'organization.updated',
          userId: null,
          detail: {
            organizationId,
            fields: Object.keys(update),
            settings: Object.keys(next ?? {}),
            via: 'server',
          },
        })
        return updated
      },
    )

  /** Server only: adds a user straight away, for imports and back-office tools. */
  const addMember: OrganizationServerEndpoints['addMember'] = createEndpoint(
    '/organization/add-member',
    { method: 'POST', body: addMemberBody, serverOnly: true },
    async (ctx): Promise<Member> => {
      const { organizationId, userId } = ctx.body
      if (!(await findOrganization(ctx.context, { id: organizationId })))
        throw orgError('ORGANIZATION_NOT_FOUND')
      if (!(await ctx.context.store.findOne<User & Row>('user', eq({ id: userId }))))
        throw new AuthwardError('NOT_FOUND', { message: 'The user was not found.' })
      const role = await checkRoles(ctx.context, settings, organizationId, ctx.body.role)
      const limit = settings.membershipLimit
      const joined = await joinOrganization(ctx.context, { organizationId, userId, role, limit })
      if (joined.outcome === 'exists') throw orgError('ALREADY_MEMBER')
      if (!joined.member) throw orgError('MEMBERSHIP_LIMIT_REACHED')
      await audit(ctx, 'member-added', userId, { organizationId, role, via: 'server' })
      return joined.member
    },
  )

  /**
   * Server only: makes a member an owner, and optionally takes ownership from someone else, for
   * an organization whose owner left or can't be reached.
   */
  const transferOwnership: OrganizationServerEndpoints['transferOwnership'] = createEndpoint(
    '/organization/transfer-ownership',
    { method: 'POST', body: transferOwnershipBody, serverOnly: true },
    async (ctx): Promise<Member> => {
      const { organizationId, userId, previousOwnerId } = ctx.body
      const lower = await checkRoles(
        ctx.context,
        settings,
        organizationId,
        ctx.body.previousOwnerRole ?? settings.autoJoinRole,
      )
      const owner = await withOrganization(ctx.context, organizationId, async (store) => {
        const who = eq({ organizationId, userId })
        const member = await store.findOne<Member & Row>('member', who)
        if (!member) throw orgError('MEMBER_NOT_FOUND')
        if (previousOwnerId && previousOwnerId !== userId)
          await store.updateMany('member', eq({ organizationId, userId: previousOwnerId }), {
            role: lower,
          })
        if (isOwner(settings, member.role)) return member
        const role = settings.creatorRole
        return (await store.update<Member & Row>('member', who, { role })) ?? member
      })
      await audit(ctx, 'ownership-transferred', userId, {
        organizationId,
        from: previousOwnerId ?? null,
      })
      return owner
    },
  )

  return { getFullOrganization, setOrganizationSettings, addMember, transferOwnership }
}
