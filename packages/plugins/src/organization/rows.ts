import {
  type AuthContext,
  AuthwardError,
  cascadeDelete,
  type DataStore,
  type EmitContext,
  emitEvent,
  type PublicSession,
} from '@authward/core'
import { orgError } from './errors'
import { EXCLUSION_MODEL, ownerCount, withOrganization } from './membership'
import { eq, isOwner, type ResolvedOrganization } from './service'
import type { Member, Organization } from './types'

type Row = Record<string, unknown>

/** Opens an organization, and optionally a team, for one session. `null` closes it. */
export async function setActive(
  context: AuthContext,
  session: PublicSession,
  organizationId: string | null,
  teamId: string | null = null,
): Promise<void> {
  const where = eq({ sessionId: session.id })
  const data = { organizationId, teamId }
  const updated = await context.store.update('activeOrganization', where, data)
  if (!updated)
    await context.store.create('activeOrganization', {
      sessionId: session.id,
      userId: session.userId,
      ...data,
    })
}

/** Loads an organization by id. */
export function findOrganization(
  context: AuthContext,
  where: Record<string, unknown>,
): Promise<(Organization & Row) | null> {
  return context.store.findOne<Organization & Row>('organization', eq(where))
}

/** Connections whose account links have no foreign key, and how those links are named. */
const LINKED: readonly (readonly [string, string])[] = [
  ['ssoConnection', 'sso-'],
  ['samlConnection', 'saml-'],
]

/**
 * Deletes an organization with every row that points at it, in other plugins' tables too, so
 * its directory tokens, domains and connections stop at once. Closes it in every session.
 */
export async function deleteOrganizationRows(
  context: AuthContext,
  store: DataStore,
  organizationId: string,
): Promise<void> {
  for (const [model, prefix] of LINKED) {
    if (!context.schema[model]) continue
    const rows = await store.findMany<{ id: string }>(model, { where: eq({ organizationId }) })
    const ids = rows.map((row) => `${prefix}${row.id}`)
    if (ids.length > 0)
      await store.deleteMany('account', [{ field: 'providerId', value: ids, operator: 'in' }])
  }
  if (context.schema.apiKey) await store.deleteMany('apiKey', eq({ organizationId }))
  await cascadeDelete(store, context.schema, 'organization', [organizationId])
  await store.updateMany('activeOrganization', eq({ organizationId }), {
    organizationId: null,
    teamId: null,
  })
  if (!(await store.delete('organization', eq({ id: organizationId }))))
    throw new AuthwardError('FORBIDDEN', { message: 'A hook stopped the deletion.' })
}

/**
 * Takes a user out of an organization: their membership, teams, relations and open sessions.
 * Invitations they sent stop working, and automatic joins won't bring them back. The last
 * owner always stays.
 * @returns the membership that was removed, or `null` when there was none
 * @throws AuthwardError LAST_OWNER
 */
export function removeMembership(
  context: AuthContext,
  settings: ResolvedOrganization,
  organizationId: string,
  userId: string,
): Promise<Member | null> {
  return withOrganization(context, organizationId, async (store) => {
    const who = eq({ organizationId, userId })
    const member = await store.findOne<Member & Row>('member', who)
    if (!member) return null
    if (isOwner(settings, member.role) && (await ownerCount(store, settings, organizationId)) <= 1)
      throw orgError('LAST_OWNER')
    await store.deleteMany('teamMember', who)
    await store.deleteMany(
      'relationship',
      eq({ organizationId, subjectType: 'user', subjectId: userId }),
    )
    await store.deleteMany('member', who)
    await store.updateMany(
      'invitation',
      eq({ organizationId, inviterId: userId, status: 'pending' }),
      { status: 'canceled' },
    )
    if (!(await store.findOne(EXCLUSION_MODEL, who)))
      await store.create(EXCLUSION_MODEL, { organizationId, userId })
    await store.updateMany('activeOrganization', who, { organizationId: null, teamId: null })
    return member
  })
}

/** Emits an organization audit event. */
export function audit(
  ctx: EmitContext,
  type: string,
  actorId: string,
  detail: Record<string, unknown>,
  userId: string = actorId,
): Promise<void> {
  return emitEvent(ctx, {
    type: `organization.${type}`,
    userId,
    ...(userId === actorId ? {} : { actorId }),
    detail,
  })
}
