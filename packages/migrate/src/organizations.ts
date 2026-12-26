import { type Auth, type AuthContext, AuthwardError, type DataStore } from '@authward/core'
import { type Bundle, bundleOf, type Tally } from './organization-bundle'
import type {
  ImportedOrganization,
  ImportedOrganizations,
  OrganizationImportOptions,
  OrganizationImportResult,
} from './organization-types'

function slugOf({ slug, name, id }: ImportedOrganization): string {
  const clean = (value: string): string =>
    value
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 44)
      .replace(/-$/, '')
  const usable = [slug ?? '', name, id].map(clean).find((value) => value.length >= 2)
  return usable ?? 'organization'
}

async function existing(
  context: AuthContext,
  model: string,
  ids: Iterable<string>,
): Promise<Set<string>> {
  const all = [...new Set(ids)]
  const found = new Set<string>()
  for (let from = 0; from < all.length; from += 200) {
    const rows = await context.store.findMany<{ id: string }>(model, {
      where: [{ field: 'id', operator: 'in', value: all.slice(from, from + 200) }],
    })
    for (const { id } of rows) found.add(id)
  }
  return found
}

async function freeSlug(store: DataStore, organization: ImportedOrganization): Promise<string> {
  const slug = slugOf(organization)
  for (let attempt = 1; attempt <= 50; attempt++) {
    const candidate = attempt === 1 ? slug : `${slug}-${attempt}`
    if ((await store.count('organization', [{ field: 'slug', value: candidate }])) === 0)
      return candidate
  }
  throw new Error(`No free slug for "${slug}".`)
}

const createdAt = (date: Date | undefined) => (date ? { createdAt: date } : {})

function write(context: AuthContext, bundle: Bundle): Promise<void> {
  const { organization, members, invitations, teams } = bundle
  const organizationId = organization.id
  return context.store.transaction(async (store) => {
    await store.create('organization', {
      id: organizationId,
      name: organization.name,
      slug: await freeSlug(store, organization),
      logo: organization.logo ?? null,
      metadata: organization.metadata ?? null,
      createdBy: organization.createdBy ?? null,
      ...createdAt(organization.createdAt),
    })
    for (const { userId, role, createdAt: joined } of members)
      await store.create('member', { organizationId, userId, role, ...createdAt(joined) })
    for (const { row, userIds } of teams) {
      await store.create('team', row)
      for (const userId of userIds)
        await store.create('teamMember', {
          teamId: row.id,
          organizationId,
          userId,
          role: 'member',
        })
    }
    for (const invitation of invitations) await store.create('invitation', invitation)
  })
}

/**
 * Creates organizations with their members, teams and open invitations, after
 * {@link importUsers} has created the users. Each organization is written in one transaction,
 * and one whose id already exists is left alone, so an import that stopped can run again. The
 * result lists everyone and everything that was left out, and why.
 * @example
 * await importOrganizations(auth, betterAuthOrganizations(tables), { dryRun: true })
 * @throws AuthwardError INVALID_OPTIONS without the `organization` plugin
 */
export async function importOrganizations(
  auth: Pick<Auth, '$context'>,
  data: ImportedOrganizations,
  options: OrganizationImportOptions = {},
): Promise<OrganizationImportResult> {
  const context = await auth.$context
  if (!context.schema.organization || !context.schema.member)
    throw new AuthwardError('INVALID_OPTIONS', {
      message: 'importOrganizations: add the organization plugin first.',
    })
  const tally: Tally = {
    organizations: 0,
    members: 0,
    invitations: 0,
    teams: 0,
    dropped: [...(data.dropped ?? [])],
    failed: [],
    withoutOwner: [],
  }
  const users = await existing(
    context,
    'user',
    data.members.map(({ userId }) => userId),
  )
  const known = await existing(
    context,
    'organization',
    data.organizations.map(({ id }) => id),
  )
  for (const organization of data.organizations) {
    const { id } = organization
    if (known.has(id)) {
      tally.dropped.push({ organizationId: id, what: 'organization', why: 'it already exists' })
      continue
    }
    known.add(id)
    const bundle = bundleOf({ context, data, options, users, tally }, organization)
    try {
      if (!options.dryRun) await write(context, bundle)
      tally.organizations += 1
      tally.members += bundle.members.length
      tally.invitations += bundle.invitations.length
      tally.teams += bundle.teams.length
    } catch (error) {
      tally.failed.push({
        organizationId: id,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return tally
}
