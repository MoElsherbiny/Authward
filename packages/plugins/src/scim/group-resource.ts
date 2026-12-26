import { authUrl, type EndpointContext } from '@authward/core'
import { eq } from '../shared/endpoint-types'
import { GROUP_MODEL, membersByGroup } from './groups'
import { asObject } from './input'
import { scimProblem, URN } from './protocol'
import { page, userLocation } from './resource'
import type { ScimGroupRow } from './types'

type Json = Record<string, unknown>
type Row = Record<string, unknown>

const iso = (value: Date | string): string => new Date(value).toISOString()

/** Where a group lives, for `meta.location` and the `Location` header. */
export function groupLocation(ctx: EndpointContext, id: string): string {
  return authUrl(ctx, `/scim/v2/Groups/${encodeURIComponent(id)}`)
}

/** A group as a SCIM Group resource. `members` is left out when it is `null`. */
export function toGroup(ctx: EndpointContext, group: ScimGroupRow, members: string[] | null): Json {
  return {
    schemas: [URN.group],
    id: group.id,
    displayName: group.displayName,
    ...(group.externalId ? { externalId: group.externalId } : {}),
    ...(members
      ? { members: members.map((value) => ({ value, $ref: userLocation(ctx, value) })) }
      : {}),
    meta: {
      resourceType: 'Group',
      created: iso(group.createdAt),
      lastModified: iso(group.updatedAt),
      location: groupLocation(ctx, group.id),
    },
  }
}

const FILTER = /^\s*(displayName|externalId|id)\s+eq\s+"((?:[^"\\]|\\.){0,255})"\s*$/i

/**
 * The store fields for a group filter: `eq` on displayName, externalId or id.
 * @throws AuthwardError SCIM_INVALID_FILTER
 */
function groupFilter(filter: unknown): Json {
  if (typeof filter !== 'string' || filter.trim() === '') return {}
  const match = FILTER.exec(filter)
  if (!match)
    throw scimProblem('SCIM_INVALID_FILTER', 'Only eq filters on displayName or externalId work.')
  const attribute = (match[1] ?? '').toLowerCase()
  const value = (match[2] ?? '').replace(/\\(.)/g, '$1')
  if (attribute === 'displayname') return { displayName: value }
  return attribute === 'id' ? { id: value } : { externalId: value }
}

/** True when the request asks to leave members out, as Microsoft Entra ID does. */
export function skipsMembers(query: unknown): boolean {
  const excluded = String(asObject(query).excludedAttributes ?? '').toLowerCase()
  return excluded.split(',').some((name) => name.trim() === 'members')
}

/** One page of an organization's groups, as a SCIM ListResponse. */
export async function listGroups(
  ctx: EndpointContext,
  organizationId: string,
  query: Json,
): Promise<Json> {
  const where = eq({ organizationId, ...groupFilter(query.filter) })
  const { offset, limit } = page(query)
  const total = await ctx.context.store.count(GROUP_MODEL, where)
  const groups =
    limit === 0
      ? []
      : await ctx.context.store.findMany<ScimGroupRow & Row>(GROUP_MODEL, {
          where,
          limit,
          offset,
          sortBy: { field: 'createdAt', direction: 'asc' },
        })
  const skip = skipsMembers(query)
  const members = skip
    ? null
    : await membersByGroup(
        ctx,
        groups.map((group) => group.id),
      )
  const resources = groups.map((group) => toGroup(ctx, group, members?.get(group.id) ?? null))
  return {
    schemas: [URN.list],
    totalResults: total,
    startIndex: offset + 1,
    itemsPerPage: resources.length,
    Resources: resources,
  }
}
