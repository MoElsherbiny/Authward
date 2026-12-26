import {
  AuthwardError,
  createEndpoint,
  type EndpointContext,
  isAuthwardError,
  requireSession,
  type SessionData,
} from '@authward/core'
import type { Get, Post } from './endpoint-types'
import { orgError } from './errors'
import { pendingInvitation } from './invite-endpoints'
import { joinOrganization } from './membership'
import { organizationGuard } from './registry'
import { audit, findOrganization, setActive } from './rows'
import {
  type InvitationIdBody,
  type InvitationIdQuery,
  invitationIdBody,
  invitationIdQuery,
} from './schemas-more'
import {
  checkRoles,
  checkSecurity,
  coversOrgRoles,
  eq,
  findMember,
  isOwner,
  memberCan,
  type ResolvedOrganization,
} from './service'
import type { Invitation, Member } from './types'

type Row = Record<string, unknown>

/** An invitation with what the invitee needs to decide. */
export interface InvitationDetails extends Invitation {
  readonly organizationName: string
  readonly organizationSlug: string
  readonly inviterEmail: string | null
}

/** What `acceptInvitation` returns. */
export interface AcceptedInvitation {
  readonly invitation: Invitation
  readonly member: Member
}

/** The endpoints the invited person uses. */
export type InviteeEndpoints = {
  readonly acceptInvitation: Post<
    '/organization/accept-invitation',
    InvitationIdBody,
    AcceptedInvitation
  >
  readonly rejectInvitation: Post<'/organization/reject-invitation', InvitationIdBody, Invitation>
  readonly getInvitation: Get<'/organization/get-invitation', InvitationIdQuery, InvitationDetails>
  readonly listUserInvitations: Get<'/organization/list-user-invitations', undefined, Invitation[]>
}

const sameEmail = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** The signed-in user's own pending invitation. Anyone else's reads as not found. */
async function ownInvitation(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  invitationId: string,
): Promise<{ data: SessionData; invitation: Invitation & Row }> {
  const data = await requireSession(ctx)
  const invitation = await pendingInvitation(ctx, { id: invitationId })
  if (!invitation || !sameEmail(invitation.email, data.user.email))
    throw orgError('INVITATION_NOT_FOUND')
  if (settings.requireVerifiedInvitee && !data.user.emailVerified)
    throw new AuthwardError('EMAIL_NOT_VERIFIED')
  return { data, invitation }
}

/** Marks a pending invitation once. A second caller finds nothing to change. */
async function settle(
  ctx: EndpointContext,
  invitation: Invitation,
  status: Invitation['status'],
): Promise<Invitation> {
  const changed = await ctx.context.store.updateMany(
    'invitation',
    eq({ id: invitation.id, status: 'pending' }),
    { status },
  )
  if (changed !== 1) throw orgError('INVITATION_NOT_FOUND')
  return { ...invitation, status }
}

/**
 * An invitation is worth what its sender may still give. Once they left, lost the right to
 * invite or were demoted below the role, or the role is gone, it reads as not found.
 */
async function checkSender(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  invitation: Invitation,
): Promise<void> {
  const { context } = ctx
  const { organizationId, role } = invitation
  const sender = await findMember(context, organizationId, invitation.inviterId)
  const valid =
    sender !== null &&
    (await memberCan(context, settings, sender, 'invitation:create')) &&
    (!isOwner(settings, role) || isOwner(settings, sender.role)) &&
    (await coversOrgRoles(context, settings, organizationId, sender, role))
  if (!valid) throw orgError('INVITATION_NOT_FOUND')
  await checkRoles(context, settings, organizationId, role).catch(() => {
    throw orgError('INVITATION_NOT_FOUND')
  })
}

async function join(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  invitation: Invitation,
  userId: string,
): Promise<Member> {
  const { store } = ctx.context
  const { organizationId, role, teamId } = invitation
  const joined = await joinOrganization(ctx.context, {
    organizationId,
    userId,
    role,
    limit: settings.membershipLimit,
  })
  if (joined.outcome === 'exists' && joined.member) return joined.member
  if (!joined.member) throw orgError('MEMBERSHIP_LIMIT_REACHED')
  const team = teamId ? await store.findOne('team', eq({ id: teamId, organizationId })) : null
  if (team) await store.create('teamMember', { teamId, organizationId, userId, role: 'member' })
  return joined.member
}

async function openIfAllowed(
  ctx: EndpointContext,
  data: SessionData,
  organizationId: string,
  member: Member,
): Promise<void> {
  const organization = await findOrganization(ctx.context, { id: organizationId })
  if (!organization) return
  try {
    checkSecurity(ctx, organization, data)
    await organizationGuard(ctx.context)?.open(ctx.context, { ...data, organization, member })
  } catch (error) {
    if (isAuthwardError(error)) return
    throw error
  }
  await setActive(ctx.context, data.session, organizationId)
}

/** Builds {@link InviteeEndpoints}. */
export function inviteeEndpoints(settings: ResolvedOrganization): InviteeEndpoints {
  /** Accepts an invitation and joins the organization. */
  const acceptInvitation: InviteeEndpoints['acceptInvitation'] = createEndpoint(
    '/organization/accept-invitation',
    { method: 'POST', blockImpersonation: true, body: invitationIdBody },
    async (ctx): Promise<AcceptedInvitation> => {
      const { data, invitation } = await ownInvitation(ctx, settings, ctx.body.invitationId)
      await checkSender(ctx, settings, invitation)
      const accepted = await settle(ctx, invitation, 'accepted')
      const member = await join(ctx, settings, invitation, data.user.id).catch(
        async (error: unknown) => {
          await ctx.context.store.update('invitation', eq({ id: invitation.id }), {
            status: 'pending',
          })
          throw error
        },
      )
      await openIfAllowed(ctx, data, invitation.organizationId, member)
      await audit(ctx, 'invitation-accepted', data.user.id, {
        organizationId: invitation.organizationId,
        invitationId: invitation.id,
        role: member.role,
      })
      return { invitation: accepted, member }
    },
  )

  /** Declines an invitation. */
  const rejectInvitation: InviteeEndpoints['rejectInvitation'] = createEndpoint(
    '/organization/reject-invitation',
    { method: 'POST', body: invitationIdBody },
    async (ctx): Promise<Invitation> => {
      const { data, invitation } = await ownInvitation(ctx, settings, ctx.body.invitationId)
      const rejected = await settle(ctx, invitation, 'rejected')
      await audit(ctx, 'invitation-rejected', data.user.id, {
        organizationId: invitation.organizationId,
        invitationId: invitation.id,
      })
      return rejected
    },
  )

  /** Returns an invitation, for the accept page. */
  const getInvitation: InviteeEndpoints['getInvitation'] = createEndpoint(
    '/organization/get-invitation',
    { method: 'GET', query: invitationIdQuery },
    async (ctx): Promise<InvitationDetails> => {
      const { user } = await requireSession(ctx)
      const invitation = await pendingInvitation(ctx, { id: ctx.query.invitationId })
      if (!invitation) throw orgError('INVITATION_NOT_FOUND')
      const member = await findMember(ctx.context, invitation.organizationId, user.id)
      const allowed = member
        ? await memberCan(ctx.context, settings, member, 'invitation:create')
        : sameEmail(invitation.email, user.email)
      const organization = await findOrganization(ctx.context, { id: invitation.organizationId })
      if (!allowed || !organization) throw orgError('INVITATION_NOT_FOUND')
      const inviter = await ctx.context.store.findOne<{ email: string }>(
        'user',
        eq({ id: invitation.inviterId }),
      )
      return {
        ...invitation,
        organizationName: organization.name,
        organizationSlug: organization.slug,
        inviterEmail: inviter?.email ?? null,
      }
    },
  )

  /** Lists the invitations sent to the signed-in user's email. */
  const listUserInvitations: InviteeEndpoints['listUserInvitations'] = createEndpoint(
    '/organization/list-user-invitations',
    { method: 'GET' },
    async (ctx): Promise<Invitation[]> => {
      const { user } = await requireSession(ctx)
      // An unproven address must not find invitations meant for its owner. The emailed link can.
      if (!user.emailVerified) return []
      return ctx.context.store.findMany<Invitation & Row>('invitation', {
        where: [
          ...eq({ email: user.email.toLowerCase(), status: 'pending' }),
          { field: 'expiresAt', value: ctx.context.now(), operator: 'gt' },
        ],
        limit: 100,
      })
    },
  )

  return { acceptInvitation, rejectInvitation, getInvitation, listUserInvitations }
}
