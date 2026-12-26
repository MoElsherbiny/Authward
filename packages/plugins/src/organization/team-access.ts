import { AuthwardError, type EndpointContext, requireSession } from '@authward/core'
import { orgError } from './errors'
import {
  eq,
  findMember,
  type MemberAccess,
  memberAccess,
  memberCan,
  type ResolvedOrganization,
} from './service'
import type { Team, TeamMember } from './types'

type Row = Record<string, unknown>

/** What a team endpoint knows once the checks pass. */
export interface TeamAccess extends MemberAccess {
  readonly team: Team
}

/** Loads a team for a member of its organization. Anyone else gets TEAM_NOT_FOUND. */
export async function teamAccess(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  teamId: string,
): Promise<TeamAccess> {
  if (!settings.teams) throw new AuthwardError('FEATURE_DISABLED')
  const { user } = await requireSession(ctx)
  const team = await ctx.context.store.findOne<Team & Row>('team', eq({ id: teamId }))
  if (!team || !(await findMember(ctx.context, team.organizationId, user.id)))
    throw orgError('TEAM_NOT_FOUND')
  return { ...(await memberAccess(ctx, team.organizationId)), team }
}

/** Org-wide `team:update`, or a lead of this team. */
export async function canManage(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  access: TeamAccess,
): Promise<boolean> {
  if (await memberCan(ctx.context, settings, access.member, 'team:update')) return true
  const own = await ctx.context.store.findOne<TeamMember & Row>(
    'teamMember',
    eq({ teamId: access.team.id, userId: access.user.id }),
  )
  return own?.role === 'lead'
}

/** Whether a non-manager team lead may modify or remove `targetUserId` in this team. */
export async function mayLeadActOn(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  access: TeamAccess,
  targetUserId: string,
  existing: TeamMember | null,
): Promise<boolean> {
  if (existing?.role === 'lead') return false
  const target = await findMember(ctx.context, access.organization.id, targetUserId)
  if (target && (await memberCan(ctx.context, settings, target, 'team:update'))) return false
  return true
}

/** Refuses when teams are turned off. */
export function enabled(settings: ResolvedOrganization): void {
  if (!settings.teams) throw new AuthwardError('FEATURE_DISABLED')
}
