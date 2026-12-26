import {
  AuthwardError,
  createEndpoint,
  type EndpointContext,
  isUniqueViolation,
  requireSession,
} from '@authward/core'
import type { Page, PageInput } from '../shared/page'
import type { Get, Post, Status } from './endpoint-types'
import { orgError } from './errors'
import { withOrganization } from './membership'
import { organizationChanges } from './org-changes'
import { organizationsOf } from './org-list'
import { requireProof } from './proof'
import { audit, deleteOrganizationRows, findOrganization, setActive } from './rows'
import {
  type CheckSlugBody,
  type CreateOrganizationBody,
  checkSlugBody,
  createOrganizationBody,
  type DeleteOrganizationBody,
  deleteOrganizationBody,
  pageQuery,
  type SetActiveBody,
  setActiveBody,
  type UpdateOrganizationBody,
  updateOrganizationBody,
} from './schemas'
import {
  eq,
  memberAccess,
  memberCan,
  type ResolvedOrganization,
  requirePermission,
  visibleTo,
} from './service'
import type { Member, Organization } from './types'

/** What `createOrganization` returns. */
export interface CreatedOrganization {
  readonly organization: Organization
  readonly member: Member
}

/** The endpoints that create, change, open and delete organizations. */
export type OrganizationCrudEndpoints = {
  readonly createOrganization: Post<
    '/organization/create',
    CreateOrganizationBody,
    CreatedOrganization
  >
  readonly updateOrganization: Post<'/organization/update', UpdateOrganizationBody, Organization>
  readonly deleteOrganization: Post<'/organization/delete', DeleteOrganizationBody, Status>
  readonly listOrganizations: Get<'/organization/list', PageInput, Page<Organization>>
  readonly setActiveOrganization: Post<
    '/organization/set-active',
    SetActiveBody,
    { organization: Organization | null }
  >
  readonly checkOrganizationSlug: Post<
    '/organization/check-slug',
    CheckSlugBody,
    { available: boolean }
  >
}

async function canCreate(settings: ResolvedOrganization, ctx: EndpointContext): Promise<string> {
  const { user } = await requireSession(ctx)
  const rule = settings.options.allowUserToCreateOrganization ?? true
  const allowed = typeof rule === 'function' ? await rule(user) : rule
  if (!allowed) throw orgError('PERMISSION_DENIED')
  const created = await ctx.context.store.count('organization', eq({ createdBy: user.id }))
  if (created >= settings.organizationLimit) throw orgError('ORGANIZATION_LIMIT_REACHED')
  return user.id
}

async function slugFree(ctx: EndpointContext, slug: string): Promise<boolean> {
  return (await findOrganization(ctx.context, { slug })) === null
}

/** Builds the endpoints that create, change, open and delete organizations. */
export function organizationCrudEndpoints(
  settings: ResolvedOrganization,
): OrganizationCrudEndpoints {
  /** Creates an organization with the signed-in user as its owner. */
  const createOrganization: OrganizationCrudEndpoints['createOrganization'] = createEndpoint(
    '/organization/create',
    { method: 'POST', body: createOrganizationBody },
    async (ctx): Promise<CreatedOrganization> => {
      const userId = await canCreate(settings, ctx)
      const { session } = await requireSession(ctx)
      if (!(await slugFree(ctx, ctx.body.slug))) throw orgError('SLUG_TAKEN')
      const { name, slug, logo, metadata } = ctx.body
      const created = await ctx.context.store
        .transaction(async (store) => {
          const organization = await store.create<Organization & Record<string, unknown>>(
            'organization',
            { name, slug, logo: logo ?? null, metadata: metadata ?? null, createdBy: userId },
          )
          if (!organization) throw new AuthwardError('FORBIDDEN')
          const member = await store.create<Member & Record<string, unknown>>('member', {
            organizationId: organization.id,
            userId,
            role: settings.creatorRole,
          })
          if (!member) throw new AuthwardError('FORBIDDEN')
          return { organization, member }
        })
        .catch((error: unknown) => {
          throw isUniqueViolation(error) ? orgError('SLUG_TAKEN') : error
        })
      if (!ctx.body.keepCurrentActive)
        await setActive(ctx.context, session, created.organization.id)
      await audit(ctx, 'created', userId, { organizationId: created.organization.id })
      return created
    },
  )

  /** Updates the organization's name, address, logo or metadata. */
  const updateOrganization: OrganizationCrudEndpoints['updateOrganization'] = createEndpoint(
    '/organization/update',
    { method: 'POST', body: updateOrganizationBody },
    async (ctx): Promise<Organization> => {
      const access = await requirePermission(
        ctx,
        settings,
        ctx.body.organizationId,
        'organization:update',
      )
      const { data } = ctx.body
      const id = access.organization.id
      if (data.slug && data.slug !== access.organization.slug && !(await slugFree(ctx, data.slug)))
        throw orgError('SLUG_TAKEN')
      const update = await organizationChanges(ctx, settings, access, data)
      const updated = await ctx.context.store
        .update<Organization & Record<string, unknown>>('organization', eq({ id }), update)
        .catch((error: unknown) => {
          throw isUniqueViolation(error) ? orgError('SLUG_TAKEN') : error
        })
      if (!updated) throw orgError('ORGANIZATION_NOT_FOUND')
      await audit(ctx, 'updated', access.user.id, {
        organizationId: id,
        fields: Object.keys(update),
      })
      return updated
    },
  )

  /** Deletes the organization with everything in it. Owners only, after a recent sign-in. */
  const deleteOrganization: OrganizationCrudEndpoints['deleteOrganization'] = createEndpoint(
    '/organization/delete',
    { method: 'POST', stepUp: true, body: deleteOrganizationBody },
    async (ctx): Promise<Status> => {
      const access = await requirePermission(
        ctx,
        settings,
        ctx.body.organizationId,
        'organization:delete',
      )
      await requireProof(ctx, settings, access)
      const { id } = access.organization
      await withOrganization(ctx.context, id, (store) =>
        deleteOrganizationRows(ctx.context, store, id),
      )
      await audit(ctx, 'deleted', access.user.id, { organizationId: access.organization.id })
      return { status: true }
    },
  )

  /** Lists the organizations the signed-in user belongs to, a page at a time. */
  const listOrganizations: OrganizationCrudEndpoints['listOrganizations'] = createEndpoint(
    '/organization/list',
    { method: 'GET', query: pageQuery },
    async (ctx): Promise<Page<Organization>> => {
      const { user } = await requireSession(ctx)
      return organizationsOf(ctx.context, settings, user.id, ctx.query)
    },
  )

  /** Sets the session's active organization. */
  const setActiveOrganization: OrganizationCrudEndpoints['setActiveOrganization'] = createEndpoint(
    '/organization/set-active',
    { method: 'POST', allowImpersonation: true, body: setActiveBody },
    async (ctx): Promise<{ organization: Organization | null }> => {
      const { session } = await requireSession(ctx)
      const { organizationId, organizationSlug } = ctx.body
      if (organizationId === null || (organizationId === undefined && !organizationSlug)) {
        await setActive(ctx.context, session, null)
        return { organization: null }
      }
      const bySlug = organizationSlug
        ? await findOrganization(ctx.context, { slug: organizationSlug })
        : null
      const id = organizationId ?? bySlug?.id
      if (!id) throw orgError('ORGANIZATION_NOT_FOUND')
      const access = await memberAccess(ctx, id)
      await setActive(ctx.context, session, access.organization.id)
      const mayUpdate = await memberCan(ctx.context, settings, access.member, 'organization:update')
      return { organization: visibleTo(access.organization, mayUpdate) }
    },
  )

  /** Checks whether an organization address (slug) is free. */
  const checkOrganizationSlug: OrganizationCrudEndpoints['checkOrganizationSlug'] = createEndpoint(
    '/organization/check-slug',
    { method: 'POST', allowImpersonation: true, body: checkSlugBody },
    async (ctx): Promise<{ available: boolean }> => {
      await requireSession(ctx)
      return { available: await slugFree(ctx, ctx.body.slug) }
    },
  )

  return {
    createOrganization,
    updateOrganization,
    deleteOrganization,
    listOrganizations,
    setActiveOrganization,
    checkOrganizationSlug,
  }
}
