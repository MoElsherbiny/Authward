import type { AfterHook, AuthPlugin, PluginHook, User } from '@authward/core'
import { autoJoin, followSession } from './auto-join'
import { organizationUserDeletion } from './deletion'
import { ORGANIZATION_ERROR_CODES } from './errors'
import { type InviteEndpoints, inviteEndpoints } from './invite-endpoints'
import { type InviteeEndpoints, inviteeEndpoints } from './invitee-endpoints'
import { type MemberEndpoints, memberEndpoints } from './member-endpoints'
import { type OrganizationCrudEndpoints, organizationCrudEndpoints } from './org-endpoints'
import { registerOrganizationSettings } from './registry'
import { type RelationEndpoints, relationEndpoints } from './relation-endpoints'
import { type RoleEndpoints, roleEndpoints } from './role-endpoints'
import { organizationSchema } from './schema'
import { type OrganizationServerEndpoints, organizationServerEndpoints } from './server-endpoints'
import { activeIds, resolveOrganization } from './service'
import { type TeamEndpoints, teamEndpoints } from './team-endpoints'
import type { OrganizationOptions } from './types'

/** Every organization endpoint. */
export type OrganizationEndpoints = OrganizationCrudEndpoints &
  OrganizationServerEndpoints &
  MemberEndpoints &
  InviteEndpoints &
  InviteeEndpoints &
  TeamEndpoints &
  RoleEndpoints &
  RelationEndpoints

/** What `organization` adds to the session. */
export type OrganizationFields = {
  /** The open organization, or `null` for the personal account. `getSession` answers it. */
  readonly session: { activeOrganizationId?: string | null }
}

/** Adds `activeOrganizationId` to `/get-session`, so the app knows which organization is open. */
const openOrganization: PluginHook<AfterHook> = {
  matcher: (ctx) => ctx.path === '/get-session',
  handler: async (ctx) => {
    const result = ctx.result as { session?: { id?: unknown } } | null
    const session = result?.session
    if (!result || typeof session?.id !== 'string') return undefined
    const { organizationId } = await activeIds(ctx.context, session.id)
    return { ...result, session: { ...session, activeOrganizationId: organizationId } }
  },
}

/**
 * Organizations, teams, invitations, roles and permissions for multi-tenant apps. Every row
 * carries its organization's id, people who are not members get "not found", and the same
 * permission check runs on your server and in the browser.
 * @example
 * plugins: [organization({ sendInvitationEmail: async (data) => mailer.send(invitationEmail(data)) })]
 */
export function organization(
  options: OrganizationOptions = {},
): AuthPlugin<OrganizationEndpoints, OrganizationFields> {
  const settings = resolveOrganization(options)
  const plugin: AuthPlugin<OrganizationEndpoints, OrganizationFields> = {
    id: 'organization',
    schema: organizationSchema,
    hooks: { after: [openOrganization] },
    endpoints: {
      ...organizationCrudEndpoints(settings),
      ...organizationServerEndpoints(settings),
      ...memberEndpoints(settings),
      ...inviteEndpoints(settings),
      ...inviteeEndpoints(settings),
      ...teamEndpoints(settings),
      ...roleEndpoints(settings),
      ...relationEndpoints(settings),
    },
    rateLimit: [
      { path: '/organization/invite-member', window: 60, max: 20 },
      { path: '/organization/accept-invitation', window: 60, max: 10 },
      { path: '/organization/check-slug', window: 60, max: 30 },
      { path: '/organization/create', window: 60, max: 10 },
      { path: '/organization/get-invitation', window: 60, max: 30 },
      { path: '/organization/reject-invitation', window: 60, max: 10 },
      { path: '/organization/create-role', window: 60, max: 20 },
      { path: '/organization/update-role', window: 60, max: 20 },
      { path: '/organization/check-relation', window: 60, max: 120 },
    ],
    userDeletion: organizationUserDeletion(settings),
    signIn: {
      async onSuccess(success, ctx) {
        await autoJoin(ctx.context, settings, success.user)
      },
    },
    async onEvent(event, context) {
      if (!context) return
      await followSession(context, event)
      if (event.type !== 'email.verified' || !event.userId) return
      const user = await context.store.findOne<User & Record<string, unknown>>('user', [
        { field: 'id', value: event.userId },
      ])
      if (user) await autoJoin(context, settings, user)
    },
    $ERROR_CODES: ORGANIZATION_ERROR_CODES,
  }
  registerOrganizationSettings(plugin, settings)
  return plugin
}
