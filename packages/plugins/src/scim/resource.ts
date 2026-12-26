import { authUrl, type EndpointContext, findUserByEmail, type User } from '@authward/core'
import { eq } from '../shared/endpoint-types'
import { ownsEmail } from './access'
import { LINK_MODEL } from './links'
import { scimProblem, URN } from './protocol'
import type { ScimUserRow } from './types'
import type { Managed } from './users'

type Json = Record<string, unknown>
type Row = Record<string, unknown>

/** Where a user lives, for `meta.location` and the `Location` header. */
export function userLocation(ctx: EndpointContext, id: string): string {
  return authUrl(ctx, `/scim/v2/Users/${encodeURIComponent(id)}`)
}

const iso = (value: Date | string): string => new Date(value).toISOString()

/** A managed user as a SCIM User resource. The id is the user's id. */
export function toResource(ctx: EndpointContext, { link, user, owned }: Managed): Json {
  return {
    schemas: [URN.user],
    id: user.id,
    ...(link.externalId ? { externalId: link.externalId } : {}),
    userName: link.userName,
    displayName: link.displayName ?? user.name,
    name: { formatted: link.displayName ?? user.name },
    // An address off the organization's domains is the person's own business.
    ...(owned ? { emails: [{ value: user.email, primary: true, type: 'work' }] } : {}),
    active: link.active,
    meta: {
      resourceType: 'User',
      created: iso(link.createdAt),
      lastModified: iso(link.updatedAt),
      location: userLocation(ctx, user.id),
    },
  }
}

/** The SCIM JSON a PATCH starts from. */
export function patchBase({ link, user }: Managed): Json {
  const displayName = link.displayName ?? user.name
  const [givenName, ...rest] = displayName.split(' ')
  return {
    userName: link.userName,
    externalId: link.externalId,
    displayName,
    // Only the full name is kept, so a patch to one part starts from a split of it.
    name: { givenName, familyName: rest.join(' ') || undefined },
    emails: [{ value: user.email, primary: true, type: 'work' }],
    active: link.active,
  }
}

const FILTER =
  /^\s*(userName|externalId|emails\.value|emails)\s+eq\s+"((?:[^"\\]|\\.){0,320})"\s*$/i

/**
 * The store query for a SCIM filter. Only `eq` on userName, externalId and emails is
 * supported, which is what Okta and Microsoft Entra ID send.
 * @throws AuthwardError SCIM_INVALID_FILTER
 */
export function filterWhere(filter: string | undefined): Json {
  if (filter === undefined || filter.trim() === '') return {}
  const match = FILTER.exec(filter)
  if (!match)
    throw scimProblem(
      'SCIM_INVALID_FILTER',
      'Only eq filters on userName, externalId or emails work.',
    )
  const attribute = (match[1] ?? '').toLowerCase()
  const value = (match[2] ?? '').replace(/\\(.)/g, '$1')
  if (attribute === 'username') return { userName: value.toLowerCase() }
  if (attribute === 'externalid') return { externalId: value }
  return { email: value.toLowerCase() }
}

/** Reads `startIndex` (from 1) and `count` (0 to 100, default 100). */
export function page(query: Json): { offset: number; limit: number } {
  const start = Number.parseInt(String(query.startIndex ?? '1'), 10)
  const count = Number.parseInt(String(query.count ?? '100'), 10)
  return {
    offset: Number.isFinite(start) && start > 1 ? start - 1 : 0,
    limit: Number.isFinite(count) ? Math.min(Math.max(count, 0), 100) : 100,
  }
}

async function managedOf(ctx: EndpointContext, links: ScimUserRow[]): Promise<Managed[]> {
  if (links.length === 0) return []
  const users = await ctx.context.store.findMany<User & Row>('user', {
    where: [{ field: 'id', operator: 'in', value: links.map((link) => link.userId) }],
    limit: links.length,
  })
  const byId = new Map(users.map((user) => [user.id, user]))
  const found: Managed[] = []
  for (const link of links) {
    const user = byId.get(link.userId)
    if (user)
      found.push({
        link,
        user,
        owned: await ownsEmail(ctx.context, link.organizationId, user.email),
      })
  }
  return found
}

/** The store fields for a filter. An email filter looks the user up only on owned domains. */
async function filterFields(
  ctx: EndpointContext,
  organizationId: string,
  query: Json,
): Promise<Json> {
  const { email, ...fields } = filterWhere(
    typeof query.filter === 'string' ? query.filter : undefined,
  )
  if (typeof email !== 'string') return fields
  if (!(await ownsEmail(ctx.context, organizationId, email))) return { ...fields, userId: '' }
  const user = await findUserByEmail(ctx.context.store, email)
  return { ...fields, userId: user?.id ?? '' }
}

/** One page of an organization's managed users, as a SCIM ListResponse. */
export async function listUsers(
  ctx: EndpointContext,
  organizationId: string,
  query: Json,
): Promise<Json> {
  const where = eq({
    organizationId,
    removed: false,
    ...(await filterFields(ctx, organizationId, query)),
  })
  const { offset, limit } = page(query)
  const total = await ctx.context.store.count(LINK_MODEL, where)
  const links =
    limit === 0
      ? []
      : await ctx.context.store.findMany<ScimUserRow & Row>(LINK_MODEL, {
          where,
          limit,
          offset,
          sortBy: { field: 'createdAt', direction: 'asc' },
        })
  const resources = (await managedOf(ctx, links)).map((item) => toResource(ctx, item))
  return {
    schemas: [URN.list],
    totalResults: total,
    startIndex: offset + 1,
    itemsPerPage: resources.length,
    Resources: resources,
  }
}
