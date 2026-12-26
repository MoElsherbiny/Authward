import type { AuthContext } from '@authward/core'
import { hasPermission } from '../access/access'
import { type Page, type PageInput, pageOf } from '../shared/page'
import type { CustomRole } from './role-endpoints'
import { eq, type ResolvedOrganization, visibleTo } from './service'
import type { Member, Organization } from './types'

type Row = Record<string, unknown>

/** One page of the organizations a user belongs to, in the order they joined. */
export async function organizationsOf(
  context: AuthContext,
  settings: ResolvedOrganization,
  userId: string,
  page: PageInput,
): Promise<Page<Organization>> {
  const members = await pageOf<Member>(context, 'member', {
    where: eq({ userId }),
    sortBy: { field: 'createdAt', direction: 'asc' },
    page,
  })
  if (members.items.length === 0) return { ...members, items: [] }
  const ids = members.items.map((member) => member.organizationId)
  const [organizations, custom] = await Promise.all([
    context.store.findMany<Organization & Row>('organization', {
      where: [{ field: 'id', value: ids, operator: 'in' }],
    }),
    context.store.findMany<CustomRole & Row>('organizationRole', {
      where: [{ field: 'organizationId', value: ids, operator: 'in' }],
    }),
  ])
  const byId = new Map(organizations.map((organization) => [organization.id, organization]))
  const items = members.items.flatMap((member) => {
    const organization = byId.get(member.organizationId)
    if (!organization) return []
    const own = custom
      .filter((row) => row.organizationId === organization.id)
      .map((row) => [row.role, { statements: row.permission }] as const)
    const roleMap = { ...Object.fromEntries(own), ...settings.roles }
    const permission = 'organization:update'
    return [visibleTo(organization, hasPermission({ roles: member.role, permission, roleMap }))]
  })
  return { ...members, items }
}
