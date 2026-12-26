import {
  AuthwardError,
  authOrigin,
  createEndpoint,
  type EndpointContext,
  isAuthwardError,
  requireSession,
  type User,
  withQuery,
} from '@authward/core'
import { type Page, pageOf } from '../shared/page'
import type { Get, Post } from './endpoint-types'
import { orgError } from './errors'
import { requireProof } from './proof'
import { audit } from './rows'
import {
  type InvitationIdBody,
  type InviteMemberBody,
  invitationIdBody,
  inviteMemberBody,
  type ListInvitationsQuery,
  listInvitationsQuery,
} from './schemas-more'
import {
  checkRoles,
  coversOrgRoles,
  eq,
  findMember,
  isOwner,
  type MemberAccess,
  type ResolvedOrganization,
  requirePermission,
} from './service'
import type { Invitation } from './types'

type Row = Record<string, unknown>

/** The endpoints admins use to invite people. */
export type InviteEndpoints = {
  readonly inviteMember: Post<'/organization/invite-member', InviteMemberBody, Invitation>
  readonly cancelInvitation: Post<'/organization/cancel-invitation', InvitationIdBody, Invitation>
  readonly listInvitations: Get<
    '/organization/list-invitations',
    ListInvitationsQuery,
    Page<Invitation>
  >
}

/** A pending invitation that has not expired, or null. */
export async function pendingInvitation(
  ctx: EndpointContext,
  where: Record<string, unknown>,
): Promise<(Invitation & Row) | null> {
  const row = await ctx.context.store.findOne<Invitation & Row>(
    'invitation',
    eq({ ...where, status: 'pending' }),
  )
  return row && row.expiresAt.getTime() > ctx.context.now().getTime() ? row : null
}

async function checkRoom(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  organizationId: string,
): Promise<void> {
  const { store } = ctx.context
  const now = ctx.context.now()
  const pending = await store.count('invitation', [
    ...eq({ organizationId, status: 'pending' }),
    { field: 'expiresAt', value: now, operator: 'gt' },
  ])
  if (pending >= settings.invitationLimit) throw orgError('INVITATION_LIMIT_REACHED')
  const members = await store.count('member', eq({ organizationId }))
  if (members + pending >= settings.membershipLimit) throw orgError('MEMBERSHIP_LIMIT_REACHED')
}

async function send(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  access: MemberAccess,
  invitation: Invitation,
): Promise<void> {
  const sender = settings.options.sendInvitationEmail
  if (!sender) return
  const page = settings.options.invitationURL ?? '/accept-invitation'
  const url = new URL(withQuery(page, { invitationId: invitation.id }), authOrigin(ctx)).toString()
  await sender(
    {
      id: invitation.id,
      email: invitation.email,
      role: invitation.role,
      organization: access.organization,
      inviter: { name: access.user.name, email: access.user.email },
      url,
      expiresAt: invitation.expiresAt,
    },
    ctx.request ?? new Request(url),
  )
}

async function checkInvitee(
  ctx: EndpointContext,
  organizationId: string,
  email: string,
  teamId: string | undefined,
): Promise<void> {
  const { store } = ctx.context
  if (teamId && !(await store.findOne('team', eq({ id: teamId, organizationId }))))
    throw orgError('TEAM_NOT_FOUND')
  const user = await store.findOne<User & Row>('user', eq({ email }))
  if (user && (await findMember(ctx.context, organizationId, user.id)))
    throw orgError('ALREADY_MEMBER')
}

async function mayManageInviteRole(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  access: MemberAccess,
  role: string,
): Promise<boolean> {
  return (
    (!isOwner(settings, role) || isOwner(settings, access.member.role)) &&
    (await coversOrgRoles(ctx.context, settings, access.organization.id, access.member, role))
  )
}

async function checkedInviteRole(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  access: MemberAccess,
  roleInput: string,
): Promise<string> {
  const role = await checkRoles(ctx.context, settings, access.organization.id, roleInput)
  if (!(await mayManageInviteRole(ctx, settings, access, role))) throw orgError('PERMISSION_DENIED')
  if (isOwner(settings, role)) await requireProof(ctx, settings, access)
  return role
}

/** Builds {@link InviteEndpoints}. */
export function inviteEndpoints(settings: ResolvedOrganization): InviteEndpoints {
  /** Invites someone by email with a role. */
  const inviteMember: InviteEndpoints['inviteMember'] = createEndpoint(
    '/organization/invite-member',
    { method: 'POST', blockImpersonation: true, body: inviteMemberBody },
    async (ctx): Promise<Invitation> => {
      const access = await requirePermission(
        ctx,
        settings,
        ctx.body.organizationId,
        'invitation:create',
      )
      const organizationId = access.organization.id
      const { email, teamId } = ctx.body
      const role = await checkedInviteRole(ctx, settings, access, ctx.body.role)
      const { store } = ctx.context
      await checkInvitee(ctx, organizationId, email, teamId)
      const expiresAt = new Date(ctx.context.now().getTime() + settings.invitationExpiresIn * 1000)
      const existing = await pendingInvitation(ctx, { organizationId, email })
      if (existing && !ctx.body.resend) throw orgError('ALREADY_INVITED')
      if (existing && !(await mayManageInviteRole(ctx, settings, access, existing.role)))
        throw orgError('PERMISSION_DENIED')
      if (!existing) await checkRoom(ctx, settings, organizationId)
      const fields = { role, teamId: teamId ?? null, expiresAt, inviterId: access.user.id }
      const invitation = existing
        ? await store.update<Invitation & Row>('invitation', eq({ id: existing.id }), fields)
        : await store.create<Invitation & Row>('invitation', {
            ...fields,
            organizationId,
            email,
            status: 'pending',
          })
      if (!invitation) throw new AuthwardError('FORBIDDEN')
      await send(ctx, settings, access, invitation)
      await audit(ctx, existing ? 'invitation-resent' : 'invitation-created', access.user.id, {
        organizationId,
        invitationId: invitation.id,
        role,
      })
      return invitation
    },
  )

  /** Cancels a pending invitation. */
  const cancelInvitation: InviteEndpoints['cancelInvitation'] = createEndpoint(
    '/organization/cancel-invitation',
    { method: 'POST', body: invitationIdBody },
    async (ctx): Promise<Invitation> => {
      await requireSession(ctx)
      const found = await ctx.context.store.findOne<Invitation & Row>(
        'invitation',
        eq({ id: ctx.body.invitationId, status: 'pending' }),
      )
      if (!found) throw orgError('INVITATION_NOT_FOUND')
      let access: MemberAccess
      try {
        access = await requirePermission(ctx, settings, found.organizationId, 'invitation:cancel')
      } catch (error) {
        if (isAuthwardError(error) && error.code === 'ORGANIZATION_NOT_FOUND')
          throw orgError('INVITATION_NOT_FOUND')
        throw error
      }
      if (!(await mayManageInviteRole(ctx, settings, access, found.role)))
        throw orgError('PERMISSION_DENIED')
      const canceled = await ctx.context.store.update<Invitation & Row>(
        'invitation',
        eq({ id: found.id, organizationId: access.organization.id }),
        { status: 'canceled' },
      )
      if (!canceled) throw orgError('INVITATION_NOT_FOUND')
      await audit(ctx, 'invitation-canceled', access.user.id, {
        organizationId: access.organization.id,
        invitationId: found.id,
      })
      return canceled
    },
  )

  /** Lists an organization's invitations, newest first, for people who may invite. */
  const listInvitations: InviteEndpoints['listInvitations'] = createEndpoint(
    '/organization/list-invitations',
    { method: 'GET', query: listInvitationsQuery },
    async (ctx): Promise<Page<Invitation>> => {
      const { organizationId, status } = ctx.query
      const access = await requirePermission(ctx, settings, organizationId, 'invitation:create')
      const where = { organizationId: access.organization.id, ...(status ? { status } : {}) }
      return pageOf<Invitation>(ctx.context, 'invitation', {
        where: eq(where),
        sortBy: { field: 'createdAt', direction: 'desc' },
        page: ctx.query,
      })
    },
  )

  return { inviteMember, cancelInvitation, listInvitations }
}
