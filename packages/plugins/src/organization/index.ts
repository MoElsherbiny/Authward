/**
 * Organizations, teams, roles and permissions.
 * @packageDocumentation
 */

export { type InvitationEmail, invitationEmail } from './email'
export { ORGANIZATION_ERROR_CODES } from './errors'
export { type OrganizationEndpoints, type OrganizationFields, organization } from './plugin'
export { requireKnownRole as requireOrganizationRole } from './registry'
export type {
  Invitation,
  InvitationEmailData,
  Member,
  MemberWithUser,
  Organization,
  OrganizationOptions,
  OrganizationSettings,
  RelationRules,
  Team,
  TeamMember,
} from './types'
