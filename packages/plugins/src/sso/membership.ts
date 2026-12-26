import { type AuthContext, emitEvent } from '@authward/core'
import { joinOrganization, reportSkippedJoin } from '../organization/membership'
import { organizationSettings } from '../organization/registry'
import { eq, findMember, isOwner } from '../organization/service'
import type { ResolvedSso } from './settings'
import type { SsoConnection } from './types'

/** The parts of a connection that decide a member's role. SAML connections have them too. */
export type MappedConnection = Pick<
  SsoConnection,
  'organizationId' | 'providerId' | 'roleMapping' | 'defaultRole'
>

/**
 * The groups the identity provider sent, as a list of strings, or `null` when it sent none of
 * that claim at all, which is not the same as being in no group.
 */
export function groupsOf(
  raw: Readonly<Record<string, unknown>>,
  claim: string | null,
): string[] | null {
  const value = claim ? raw[claim] : undefined
  if (value === undefined || value === null) return null
  if (typeof value === 'string') return [value]
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === 'string')
}

/**
 * The role the connection gives: the first rule of the mapping whose group the user is in,
 * then the connection's default, then the plugin's. A role outside `assignableRoles` is
 * never given.
 */
export function roleFor(
  settings: ResolvedSso,
  connection: MappedConnection,
  groups: readonly string[],
): string {
  const mine = new Set(groups)
  const rule = connection.roleMapping.find(
    ({ group, role }) => mine.has(group) && settings.assignableRoles.has(role),
  )
  if (rule) return rule.role
  const fallback = connection.defaultRole
  return fallback && settings.assignableRoles.has(fallback) ? fallback : settings.defaultRole
}

/** Tells the admins that a mapping has nothing to work with, since roles then stay as they are. */
async function reportMissingGroups(
  context: AuthContext,
  { organizationId, providerId }: MappedConnection,
  userId: string,
): Promise<void> {
  context.logger.warn('sso: the identity provider sent no groups, so roles were not synced', {
    providerId,
  })
  await emitEvent(
    { context },
    { type: 'sso.groups-missing', userId, detail: { organizationId, providerId } },
  )
}

/**
 * Adds the user to the connection's organization. When the connection maps groups and the
 * provider sent them, an existing member's role follows them; otherwise their role is left
 * alone, so a role given in the app stays. An owner is never changed. Someone who was removed
 * is not brought back, and a new member is skipped at the member limit; both leave an event.
 */
export async function syncMembership(
  context: AuthContext,
  settings: ResolvedSso,
  connection: MappedConnection,
  userId: string,
  groups: readonly string[] | null,
): Promise<void> {
  const { organizationId } = connection
  const organization = organizationSettings(context)
  const mapped = connection.roleMapping.length > 0
  if (mapped && groups === null) await reportMissingGroups(context, connection, userId)
  const role = roleFor(settings, connection, groups ?? [])
  const member = await findMember(context, organizationId, userId)
  if (member) {
    const follows = mapped && groups !== null && !isOwner(organization, member.role)
    if (!follows || member.role === role) return
    await context.store.update('member', eq({ id: member.id }), { role })
    await emitEvent(
      { context },
      {
        type: 'organization.member-role-changed',
        userId,
        detail: { organizationId, from: member.role, to: role, via: 'sso' },
      },
    )
    return
  }
  const { outcome } = await joinOrganization(context, {
    organizationId,
    userId,
    role,
    limit: settings.membershipLimit ?? organization.membershipLimit,
    automatic: true,
  })
  await reportSkippedJoin(context, { organizationId, userId, via: 'sso' }, outcome)
  if (outcome === 'added')
    await emitEvent(
      { context },
      { type: 'organization.member-added', userId, detail: { organizationId, role, via: 'sso' } },
    )
}
