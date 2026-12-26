import { AuthwardError, createEndpoint, requireSession } from '@authward/core'
import { type Page, pageOf } from '../shared/page'
import type { Get, Post, Status } from './endpoint-types'
import { orgError } from './errors'
import { audit, setActive } from './rows'
import {
  type AddTeamMemberBody,
  addTeamMemberBody,
  type CreateTeamBody,
  createTeamBody,
  type OrganizationIdQuery,
  organizationIdQuery,
  type RemoveTeamMemberBody,
  removeTeamMemberBody,
  type SetActiveTeamBody,
  setActiveTeamBody,
  type TeamIdBody,
  type TeamIdQuery,
  teamIdBody,
  teamIdQuery,
  type UpdateTeamBody,
  updateTeamBody,
} from './schemas-more'
import {
  eq,
  findMember,
  memberAccess,
  memberCan,
  type ResolvedOrganization,
  requirePermission,
} from './service'
import { canManage, enabled, mayLeadActOn, teamAccess } from './team-access'
import type { Team, TeamMember } from './types'

type Row = Record<string, unknown>

/** The team endpoints. */
export type TeamEndpoints = {
  readonly createTeam: Post<'/organization/create-team', CreateTeamBody, Team>
  readonly updateTeam: Post<'/organization/update-team', UpdateTeamBody, Team>
  readonly removeTeam: Post<'/organization/remove-team', TeamIdBody, Status>
  readonly listTeams: Get<'/organization/list-teams', OrganizationIdQuery, Team[]>
  readonly addTeamMember: Post<'/organization/add-team-member', AddTeamMemberBody, TeamMember>
  readonly removeTeamMember: Post<'/organization/remove-team-member', RemoveTeamMemberBody, Status>
  readonly setActiveTeam: Post<'/organization/set-active-team', SetActiveTeamBody, Status>
  readonly listTeamMembers: Get<'/organization/list-team-members', TeamIdQuery, Page<TeamMember>>
}

/** Builds {@link TeamEndpoints}. */
export function teamEndpoints(settings: ResolvedOrganization): TeamEndpoints {
  /** Creates a team in the organization. */
  const createTeam: TeamEndpoints['createTeam'] = createEndpoint(
    '/organization/create-team',
    { method: 'POST', body: createTeamBody },
    async (ctx): Promise<Team> => {
      enabled(settings)
      const access = await requirePermission(ctx, settings, ctx.body.organizationId, 'team:create')
      const organizationId = access.organization.id
      const count = await ctx.context.store.count('team', eq({ organizationId }))
      if (count >= settings.maxTeams) throw orgError('TEAM_LIMIT_REACHED')
      const team = await ctx.context.store.create<Team & Row>('team', {
        organizationId,
        name: ctx.body.name,
      })
      if (!team) throw new AuthwardError('FORBIDDEN')
      await audit(ctx, 'team-created', access.user.id, { organizationId, teamId: team.id })
      return team
    },
  )

  /** Renames a team. */
  const updateTeam: TeamEndpoints['updateTeam'] = createEndpoint(
    '/organization/update-team',
    { method: 'POST', body: updateTeamBody },
    async (ctx): Promise<Team> => {
      const access = await teamAccess(ctx, settings, ctx.body.teamId)
      if (!(await canManage(ctx, settings, access))) throw orgError('PERMISSION_DENIED')
      const organizationId = access.organization.id
      const team = await ctx.context.store.update<Team & Row>(
        'team',
        eq({ id: access.team.id, organizationId }),
        { name: ctx.body.name },
      )
      if (!team) throw orgError('TEAM_NOT_FOUND')
      await audit(ctx, 'team-updated', access.user.id, { organizationId, teamId: team.id })
      return team
    },
  )

  /** Deletes a team. */
  const removeTeam: TeamEndpoints['removeTeam'] = createEndpoint(
    '/organization/remove-team',
    { method: 'POST', body: teamIdBody },
    async (ctx): Promise<Status> => {
      const access = await teamAccess(ctx, settings, ctx.body.teamId)
      if (!(await memberCan(ctx.context, settings, access.member, 'team:delete')))
        throw orgError('PERMISSION_DENIED')
      const teamId = access.team.id
      const organizationId = access.organization.id
      await ctx.context.store.transaction(async (store) => {
        await store.deleteMany('teamMember', eq({ teamId }))
        await store.deleteMany(
          'relationship',
          eq({ organizationId, subjectType: 'team', subjectId: teamId }),
        )
        await store.updateMany('activeOrganization', eq({ teamId }), { teamId: null })
        await store.deleteMany('invitation', eq({ teamId, status: 'pending' }))
        await store.delete('team', eq({ id: teamId, organizationId }))
      })
      await audit(ctx, 'team-removed', access.user.id, { organizationId, teamId })
      return { status: true }
    },
  )

  /** Lists the organization's teams. */
  const listTeams: TeamEndpoints['listTeams'] = createEndpoint(
    '/organization/list-teams',
    { method: 'GET', query: organizationIdQuery },
    async (ctx): Promise<Team[]> => {
      enabled(settings)
      const { organization } = await memberAccess(ctx, ctx.query.organizationId)
      return ctx.context.store.findMany<Team & Row>('team', {
        where: eq({ organizationId: organization.id }),
        limit: settings.maxTeams,
      })
    },
  )

  /** Adds an organization member to a team. */
  const addTeamMember: TeamEndpoints['addTeamMember'] = createEndpoint(
    '/organization/add-team-member',
    { method: 'POST', blockImpersonation: true, body: addTeamMemberBody },
    async (ctx): Promise<TeamMember> => {
      const access = await teamAccess(ctx, settings, ctx.body.teamId)
      const role = ctx.body.role ?? 'member'
      const manager = await memberCan(ctx.context, settings, access.member, 'team:update')
      if (!(manager || (role === 'member' && (await canManage(ctx, settings, access)))))
        throw orgError('PERMISSION_DENIED')
      const organizationId = access.organization.id
      const { userId } = ctx.body
      if (!(await findMember(ctx.context, organizationId, userId)))
        throw orgError('MEMBER_NOT_FOUND')
      const where = eq({ teamId: access.team.id, userId })
      const existing = await ctx.context.store.findOne<TeamMember & Row>('teamMember', where)
      if (!manager && !(await mayLeadActOn(ctx, settings, access, userId, existing)))
        throw orgError('PERMISSION_DENIED')
      const row = existing
        ? await ctx.context.store.update<TeamMember & Row>('teamMember', where, { role })
        : await ctx.context.store.create<TeamMember & Row>('teamMember', {
            teamId: access.team.id,
            organizationId,
            userId,
            role,
          })
      if (!row) throw new AuthwardError('FORBIDDEN')
      await audit(
        ctx,
        'team-member-added',
        access.user.id,
        { organizationId, teamId: access.team.id, role },
        userId,
      )
      return row
    },
  )

  /** Removes a member from a team. */
  const removeTeamMember: TeamEndpoints['removeTeamMember'] = createEndpoint(
    '/organization/remove-team-member',
    { method: 'POST', body: removeTeamMemberBody },
    async (ctx): Promise<Status> => {
      const access = await teamAccess(ctx, settings, ctx.body.teamId)
      const { userId } = ctx.body
      if (userId !== access.user.id) {
        const manager = await memberCan(ctx.context, settings, access.member, 'team:update')
        if (!manager) {
          if (!(await canManage(ctx, settings, access))) throw orgError('PERMISSION_DENIED')
          const existing = await ctx.context.store.findOne<TeamMember & Row>(
            'teamMember',
            eq({ teamId: access.team.id, userId }),
          )
          if (!(await mayLeadActOn(ctx, settings, access, userId, existing)))
            throw orgError('PERMISSION_DENIED')
        }
      }
      await ctx.context.store.deleteMany('teamMember', eq({ teamId: access.team.id, userId }))
      await ctx.context.store.updateMany(
        'activeOrganization',
        eq({ teamId: access.team.id, userId }),
        { teamId: null },
      )
      const detail = { organizationId: access.organization.id, teamId: access.team.id }
      await audit(ctx, 'team-member-removed', access.user.id, detail, userId)
      return { status: true }
    },
  )

  /** Sets the session's active team. */
  const setActiveTeam: TeamEndpoints['setActiveTeam'] = createEndpoint(
    '/organization/set-active-team',
    { method: 'POST', allowImpersonation: true, body: setActiveTeamBody },
    async (ctx): Promise<Status> => {
      enabled(settings)
      const { session } = await requireSession(ctx)
      if (ctx.body.teamId === null) {
        await ctx.context.store.updateMany('activeOrganization', eq({ sessionId: session.id }), {
          teamId: null,
        })
        return { status: true }
      }
      const access = await teamAccess(ctx, settings, ctx.body.teamId)
      const inTeam = await ctx.context.store.findOne(
        'teamMember',
        eq({ teamId: access.team.id, userId: access.user.id }),
      )
      if (!inTeam) throw orgError('TEAM_NOT_FOUND')
      await setActive(ctx.context, session, access.organization.id, access.team.id)
      return { status: true }
    },
  )

  /** Lists a team's members, a page at a time. */
  const listTeamMembers: TeamEndpoints['listTeamMembers'] = createEndpoint(
    '/organization/list-team-members',
    { method: 'GET', query: teamIdQuery },
    async (ctx): Promise<Page<TeamMember>> => {
      const access = await teamAccess(ctx, settings, ctx.query.teamId)
      return pageOf<TeamMember>(ctx.context, 'teamMember', {
        where: eq({ teamId: access.team.id }),
        sortBy: { field: 'createdAt', direction: 'asc' },
        page: ctx.query,
      })
    },
  )

  return {
    createTeam,
    updateTeam,
    removeTeam,
    listTeams,
    addTeamMember,
    removeTeamMember,
    setActiveTeam,
    listTeamMembers,
  }
}
