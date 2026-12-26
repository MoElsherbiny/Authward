import type { AuthContext, User, Where } from '@authward/core'
import { parseRoles } from '../access/access'
import { type Page, type PageInput, pageOf } from '../shared/page'
import { eq } from './service'
import type { Member, MemberWithUser } from './types'

type Row = Record<string, unknown>

const OLDEST_FIRST = { field: 'createdAt', direction: 'asc' } as const
/** Members read at a time while searching. */
const BATCH = 500

/** What to look for in a member list. */
export interface MemberFilter extends PageInput {
  /** Part of the person's name or email. */
  readonly search?: string | undefined
  /** One role name. Matches people who hold several roles too. */
  readonly role?: string | undefined
}

async function withUsers(
  context: AuthContext,
  members: readonly Member[],
): Promise<MemberWithUser[]> {
  if (members.length === 0) return []
  const users = await context.store.findMany<User & Row>('user', {
    where: [{ field: 'id', value: members.map((member) => member.userId), operator: 'in' }],
  })
  const byId = new Map(users.map((user) => [user.id, user]))
  return members.map((member) => {
    const user = byId.get(member.userId)
    return {
      ...member,
      user: {
        id: member.userId,
        name: user?.name ?? '',
        email: user?.email ?? '',
        image: user?.image ?? null,
      },
    }
  })
}

const matches = (member: MemberWithUser, filter: MemberFilter): boolean => {
  if (filter.role !== undefined && !parseRoles(member.role).includes(filter.role)) return false
  const text = filter.search?.toLowerCase()
  if (!text) return true
  return [member.user.name, member.user.email].some((value) => value.toLowerCase().includes(text))
}

/** Names live on the user, not the member, so a search reads this organization's people only. */
async function search(
  context: AuthContext,
  organizationId: string,
  filter: MemberFilter,
): Promise<Page<MemberWithUser>> {
  const { limit = 100, offset = 0, role } = filter
  const where: Where[] = eq({ organizationId })
  if (role !== undefined) where.push({ field: 'role', value: role, operator: 'contains' })
  const found: MemberWithUser[] = []
  for (let read = BATCH, at = 0; read === BATCH; at += BATCH) {
    const members = await context.store.findMany<Member & Row>('member', {
      where,
      sortBy: OLDEST_FIRST,
      limit: BATCH,
      offset: at,
    })
    read = members.length
    const people = await withUsers(context, members)
    found.push(...people.filter((member) => matches(member, filter)))
  }
  return { items: found.slice(offset, offset + limit), total: found.length, limit, offset }
}

/** One page of an organization's members with each user's public details, oldest first. */
export async function membersPage(
  context: AuthContext,
  organizationId: string,
  filter: MemberFilter = {},
): Promise<Page<MemberWithUser>> {
  if (filter.search !== undefined || filter.role !== undefined)
    return search(context, organizationId, filter)
  const page = await pageOf<Member>(context, 'member', {
    where: eq({ organizationId }),
    sortBy: OLDEST_FIRST,
    page: filter,
  })
  return { ...page, items: await withUsers(context, page.items) }
}
