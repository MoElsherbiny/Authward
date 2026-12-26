import { type EndpointContext, emitEvent, isUniqueViolation } from '@authward/core'
import { organizationSettings } from '../organization/registry'
import { eq, isOwner } from '../organization/service'
import type { Member } from '../organization/types'
import { LINK_MODEL } from './links'
import { scimProblem } from './protocol'
import type { ResolvedScim } from './settings'
import type { ScimGroupMemberRow, ScimGroupRow } from './types'

/** The table of directory groups. */
export const GROUP_MODEL = 'scimGroup'
/** The table of group memberships. */
export const MEMBER_MODEL = 'scimGroupMember'
/** Most groups one organization may have. */
export const MAXIMUM_GROUPS = 1000
/** Most members one group may have. */
export const MAXIMUM_MEMBERS = 10_000

type Row = Record<string, unknown>

/** The organization's group, or `null` when it has none with this id. */
export function groupOf(
  ctx: EndpointContext,
  organizationId: string,
  id: string,
): Promise<ScimGroupRow | null> {
  return ctx.context.store.findOne<ScimGroupRow & Row>(GROUP_MODEL, eq({ organizationId, id }))
}

/** The user ids in a group. */
export async function memberIdsOf(ctx: EndpointContext, groupId: string): Promise<string[]> {
  const rows = await ctx.context.store.findMany<ScimGroupMemberRow & Row>(MEMBER_MODEL, {
    where: eq({ groupId }),
    limit: MAXIMUM_MEMBERS,
  })
  return rows.map((row) => row.userId)
}

/** The user ids of several groups at once. */
export async function membersByGroup(
  ctx: EndpointContext,
  groupIds: readonly string[],
): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>(groupIds.map((id) => [id, []]))
  if (groupIds.length === 0) return found
  const rows = await ctx.context.store.findMany<ScimGroupMemberRow & Row>(MEMBER_MODEL, {
    where: [{ field: 'groupId', operator: 'in', value: groupIds }],
  })
  for (const { groupId, userId } of rows) found.get(groupId)?.push(userId)
  return found
}

/** Rows handled by one query, below what databases allow in one list of values. */
const BATCH = 500

function* batches<T>(items: readonly T[]): Generator<readonly T[]> {
  for (let at = 0; at < items.length; at += BATCH) yield items.slice(at, at + BATCH)
}

/**
 * Checks new members: each must be a user this organization's directory manages.
 * @throws AuthwardError SCIM_INVALID_VALUE
 */
async function checkMembers(
  ctx: EndpointContext,
  organizationId: string,
  ids: readonly string[],
): Promise<void> {
  for (const batch of batches(ids)) {
    const known = await ctx.context.store.count(LINK_MODEL, [
      ...eq({ organizationId, removed: false }),
      { field: 'userId', operator: 'in', value: batch },
    ])
    if (known < batch.length)
      throw scimProblem('SCIM_INVALID_VALUE', 'Every member must be a user of this directory.')
  }
}

/** The role each user's groups give, or `defaultRole` when no mapped group has them. */
async function rolesFromGroups(
  ctx: EndpointContext,
  settings: ResolvedScim,
  organizationId: string,
  userIds: readonly string[],
): Promise<Map<string, string>> {
  const { store } = ctx.context
  const [groups, memberships] = await Promise.all([
    store.findMany<ScimGroupRow & Row>(GROUP_MODEL, { where: eq({ organizationId }) }),
    store.findMany<ScimGroupMemberRow & Row>(MEMBER_MODEL, {
      where: [...eq({ organizationId }), { field: 'userId', operator: 'in', value: userIds }],
    }),
  ])
  const names = new Map(groups.map((group) => [group.id, group.displayName.toLowerCase()]))
  return new Map(
    userIds.map((userId) => {
      const mine = new Set(
        memberships.filter((row) => row.userId === userId).map((row) => names.get(row.groupId)),
      )
      const rule = settings.groupRoles.find(([name]) => mine.has(name))
      return [userId, rule?.[1] ?? settings.defaultRole]
    }),
  )
}

/**
 * Sets each user's organization role from their groups. Does nothing unless `groupRoles`
 * is set, and never changes an owner or someone who is not a member.
 */
export async function syncRoles(
  ctx: EndpointContext,
  settings: ResolvedScim,
  organizationId: string,
  userIds: Iterable<string>,
): Promise<void> {
  if (settings.groupRoles.length === 0) return
  const { store } = ctx.context
  const organization = organizationSettings(ctx.context)
  for (const batch of batches([...new Set(userIds)])) {
    const roles = await rolesFromGroups(ctx, settings, organizationId, batch)
    const members = await store.findMany<Member & Row>('member', {
      where: [...eq({ organizationId }), { field: 'userId', operator: 'in', value: batch }],
    })
    for (const member of members) {
      const role = roles.get(member.userId)
      if (!role || role === member.role || isOwner(organization, member.role)) continue
      await store.update('member', eq({ id: member.id }), { role })
      await emitEvent(ctx, {
        type: 'scim.role-changed',
        userId: member.userId,
        detail: { organizationId, from: member.role, to: role },
      })
    }
  }
}

/**
 * Makes `wanted` the members of a group. Only people who are new to it are checked and only
 * differences are written, so one change to a large group stays small.
 * @returns every user whose groups changed
 * @throws AuthwardError SCIM_INVALID_VALUE
 */
export async function setMembers(
  ctx: EndpointContext,
  group: ScimGroupRow,
  current: readonly string[],
  wanted: ReadonlySet<string>,
): Promise<string[]> {
  if (wanted.size > MAXIMUM_MEMBERS)
    throw scimProblem('SCIM_INVALID_VALUE', `A group can have at most ${MAXIMUM_MEMBERS} members.`)
  const before = new Set(current)
  const adding = [...wanted].filter((id) => !before.has(id))
  const removing = current.filter((id) => !wanted.has(id))
  const { organizationId, id: groupId } = group
  const { store } = ctx.context
  await checkMembers(ctx, organizationId, adding)
  for (const batch of batches(adding))
    await Promise.all(
      batch.map((userId) =>
        store.create(MEMBER_MODEL, { organizationId, groupId, userId }).catch((error: unknown) => {
          // A parallel request added them first, which is just as good.
          if (!isUniqueViolation(error)) throw error
        }),
      ),
    )
  for (const batch of batches(removing))
    await store.deleteMany(MEMBER_MODEL, [
      ...eq({ groupId }),
      { field: 'userId', operator: 'in', value: batch },
    ])
  return [...adding, ...removing]
}

/** Takes a user out of every group of an organization, when the directory deletes them. */
export async function dropFromGroups(
  ctx: EndpointContext,
  organizationId: string,
  userId: string,
): Promise<void> {
  await ctx.context.store.deleteMany(MEMBER_MODEL, eq({ organizationId, userId }))
}
