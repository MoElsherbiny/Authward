import { type AuthContext, normalizeEmail } from '@authward/core'
import type {
  DroppedOrganizationData,
  ImportedInvitation,
  ImportedMember,
  ImportedOrganization,
  ImportedOrganizations,
  OrganizationImportOptions,
} from './organization-types'

const WEEK = 7 * 86_400_000

/** Counts and lists for the result. */
export type Tally = {
  organizations: number
  members: number
  invitations: number
  teams: number
  dropped: DroppedOrganizationData[]
  failed: { organizationId: string; error: string }[]
  withoutOwner: string[]
}

/** One run of the import. */
export interface Import {
  readonly context: AuthContext
  readonly data: ImportedOrganizations
  readonly options: OrganizationImportOptions
  /** Users that exist, of everyone the data names. */
  readonly users: ReadonlySet<string>
  readonly tally: Tally
}

/** What is written for one organization. */
export interface Bundle {
  readonly organization: ImportedOrganization
  readonly members: readonly ImportedMember[]
  readonly invitations: readonly Record<string, unknown>[]
  readonly teams: readonly { readonly row: Record<string, unknown>; readonly userIds: string[] }[]
}

const holds = (role: string, wanted: string): boolean =>
  role
    .split(',')
    .map((part) => part.trim())
    .includes(wanted)

/** Members who exist here, once each, with roles mapped and at least one owner if possible. */
function membersOf(run: Import, id: string): ImportedMember[] {
  const { data, options, users, tally } = run
  const seen = new Map<string, ImportedMember>()
  for (const member of data.members.filter((item) => item.organizationId === id)) {
    const role = options.mapRole ? options.mapRole(member.role) : member.role
    const drop = (why: string) =>
      tally.dropped.push({ organizationId: id, what: 'member', which: member.userId, why })
    if (role === null) drop(`mapRole left out the role "${member.role}"`)
    else if (!users.has(member.userId)) drop('the user was not imported')
    else if (!seen.has(member.userId)) seen.set(member.userId, { ...member, role })
  }
  const ownerRole = options.ownerRole ?? 'owner'
  const members = [...seen.values()]
  if (members.some(({ role }) => holds(role, ownerRole))) return members
  tally.withoutOwner.push(id)
  const heir = members.find(({ role }) => holds(role, 'admin'))
  return members.map((member) => (member === heir ? { ...member, role: ownerRole } : member))
}

/** The row for an open invitation, or why there is none. */
function invitationRow(
  { context, options }: Import,
  item: ImportedInvitation,
  teamIds: ReadonlySet<string>,
): Record<string, unknown> | string {
  const now = context.now()
  const role = options.mapRole ? options.mapRole(item.role) : item.role
  const expiresAt = item.expiresAt ?? new Date(now.getTime() + WEEK)
  if (role === null) return `mapRole left out the role "${item.role}"`
  if (expiresAt <= now) return 'it has expired'
  return {
    ...(item.id ? { id: item.id } : {}),
    organizationId: item.organizationId,
    email: normalizeEmail(item.email),
    role,
    teamId: item.teamId && teamIds.has(item.teamId) ? item.teamId : null,
    status: 'pending',
    inviterId: item.inviterId ?? '',
    expiresAt,
  }
}

function invitationsOf(
  run: Import,
  id: string,
  teamIds: ReadonlySet<string>,
): Record<string, unknown>[] {
  const open = (run.data.invitations ?? []).filter((item) => item.organizationId === id)
  return open.flatMap((item) => {
    const row = invitationRow(run, item, teamIds)
    if (typeof row !== 'string') return [row]
    run.tally.dropped.push({ organizationId: id, what: 'invitation', which: item.email, why: row })
    return []
  })
}

/** Everything to write for one organization. What is left out goes on the tally. */
export function bundleOf(run: Import, organization: ImportedOrganization): Bundle {
  const { id } = organization
  const members = membersOf(run, id)
  const inside = new Set(members.map(({ userId }) => userId))
  const teams = (run.data.teams ?? [])
    .filter((team) => team.organizationId === id)
    .map((team) => {
      const userIds = [...new Set(team.userIds)].filter((userId) => {
        if (!inside.has(userId))
          run.tally.dropped.push({
            organizationId: id,
            what: 'team-member',
            which: userId,
            why: 'not a member of the organization',
          })
        return inside.has(userId)
      })
      return { row: { id: team.id, organizationId: id, name: team.name }, userIds }
    })
  const teamIds = new Set(teams.map(({ row }) => row.id))
  return { organization, members, teams, invitations: invitationsOf(run, id, teamIds) }
}
