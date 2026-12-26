import { AuthwardError, type EndpointContext, emitEvent, isUniqueViolation } from '@authward/core'
import { eq } from '../shared/endpoint-types'
import type { ScimGroupInput } from './group-input'
import type { GroupChange } from './group-patch'
import {
  GROUP_MODEL,
  MAXIMUM_GROUPS,
  MEMBER_MODEL,
  memberIdsOf,
  setMembers,
  syncRoles,
} from './groups'
import { scimProblem } from './protocol'
import type { ResolvedScim } from './settings'
import type { ScimGroupRow } from './types'

type Row = Record<string, unknown>

async function checkName(ctx: EndpointContext, organizationId: string, name: string, id?: string) {
  const same = await ctx.context.store.findOne<ScimGroupRow & Row>(
    GROUP_MODEL,
    eq({ organizationId, displayName: name }),
  )
  if (same && same.id !== id) throw nameTaken()
}

const nameTaken = () =>
  scimProblem('SCIM_UNIQUENESS', 'A group with this displayName already exists.')

/** Creates a group with its members, and sets their roles. */
export async function createGroup(
  ctx: EndpointContext,
  settings: ResolvedScim,
  organizationId: string,
  input: ScimGroupInput,
): Promise<{ group: ScimGroupRow; members: string[] }> {
  if ((await ctx.context.store.count(GROUP_MODEL, eq({ organizationId }))) >= MAXIMUM_GROUPS)
    throw scimProblem('SCIM_LIMIT', `An organization can have at most ${MAXIMUM_GROUPS} groups.`)
  await checkName(ctx, organizationId, input.displayName)
  const now = ctx.context.now()
  const group = await ctx.context.store
    .create<ScimGroupRow & Row>(GROUP_MODEL, {
      organizationId,
      displayName: input.displayName,
      externalId: input.externalId,
      createdAt: now,
      updatedAt: now,
    })
    .catch((error: unknown) => {
      throw isUniqueViolation(error) ? nameTaken() : error
    })
  if (!group) throw new AuthwardError('FORBIDDEN')
  let members: string[]
  try {
    members = await setMembers(ctx, group, [], new Set(input.members))
  } catch (error) {
    // A group with a member the directory doesn't manage must not stay behind empty.
    await ctx.context.store.delete(GROUP_MODEL, eq({ id: group.id }))
    throw error
  }
  await syncRoles(ctx, settings, organizationId, members)
  await emitEvent(ctx, {
    type: 'scim.group-created',
    userId: null,
    detail: { organizationId, groupId: group.id, members: members.length },
  })
  return { group, members }
}

/**
 * Applies a replace (PUT) or a patch to a group, then sets the roles of everyone whose
 * groups changed. A rename touches every member, since roles follow group names.
 */
export async function updateGroup(
  ctx: EndpointContext,
  settings: ResolvedScim,
  group: ScimGroupRow,
  change: GroupChange,
): Promise<{ group: ScimGroupRow; members: string[] }> {
  const { organizationId } = group
  if (change.displayName !== undefined)
    await checkName(ctx, organizationId, change.displayName, group.id)
  const current = await memberIdsOf(ctx, group.id)
  const base = change.members ?? (change.removeAll ? [] : current)
  const keep = new Set([...base, ...change.add])
  for (const id of change.remove) keep.delete(id)
  const touched = await setMembers(ctx, group, current, keep)
  const renamed = change.displayName !== undefined && change.displayName !== group.displayName
  const updated = await ctx.context.store.update<ScimGroupRow & Row>(
    GROUP_MODEL,
    eq({ id: group.id }),
    {
      ...(change.displayName === undefined ? {} : { displayName: change.displayName }),
      ...(change.externalId === undefined ? {} : { externalId: change.externalId }),
      updatedAt: ctx.context.now(),
    },
  )
  await syncRoles(ctx, settings, organizationId, renamed ? [...current, ...keep] : touched)
  await emitEvent(ctx, {
    type: 'scim.group-updated',
    userId: null,
    detail: { organizationId, groupId: group.id, changedMembers: touched.length },
  })
  return { group: updated ?? group, members: [...keep] }
}

/** Deletes a group and sets its former members' roles again. */
export async function deleteGroup(
  ctx: EndpointContext,
  settings: ResolvedScim,
  group: ScimGroupRow,
): Promise<void> {
  const members = await memberIdsOf(ctx, group.id)
  await ctx.context.store.deleteMany(MEMBER_MODEL, eq({ groupId: group.id }))
  await ctx.context.store.delete(GROUP_MODEL, eq({ id: group.id }))
  await syncRoles(ctx, settings, group.organizationId, members)
  await emitEvent(ctx, {
    type: 'scim.group-deleted',
    userId: null,
    detail: { organizationId: group.organizationId, groupId: group.id },
  })
}
