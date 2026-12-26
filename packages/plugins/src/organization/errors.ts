import { AuthwardError } from '@authward/core'

/** Error codes the organization plugin adds, with their HTTP status. */
export const ORGANIZATION_ERROR_CODES: {
  readonly ORGANIZATION_NOT_FOUND: 404
  readonly PERMISSION_DENIED: 403
  readonly SLUG_TAKEN: 409
  readonly ORGANIZATION_LIMIT_REACHED: 400
  readonly MEMBERSHIP_LIMIT_REACHED: 400
  readonly INVITATION_LIMIT_REACHED: 400
  readonly TEAM_LIMIT_REACHED: 400
  readonly INVITATION_NOT_FOUND: 404
  readonly ALREADY_MEMBER: 409
  readonly LAST_OWNER: 400
  readonly ROLE_NOT_FOUND: 400
  readonly TEAM_NOT_FOUND: 404
  readonly MEMBER_NOT_FOUND: 404
  readonly ORGANIZATION_TWO_FACTOR_REQUIRED: 403
  readonly ORGANIZATION_IP_NOT_ALLOWED: 403
  readonly ORGANIZATION_SESSION_TOO_OLD: 403
  readonly ALREADY_INVITED: 409
  readonly ROLE_IN_USE: 400
  readonly ROLE_NAME_TAKEN: 409
  readonly ORGANIZATION_SSO_REQUIRED: 403
} = {
  ORGANIZATION_NOT_FOUND: 404,
  PERMISSION_DENIED: 403,
  SLUG_TAKEN: 409,
  ORGANIZATION_LIMIT_REACHED: 400,
  MEMBERSHIP_LIMIT_REACHED: 400,
  INVITATION_LIMIT_REACHED: 400,
  TEAM_LIMIT_REACHED: 400,
  INVITATION_NOT_FOUND: 404,
  ALREADY_MEMBER: 409,
  LAST_OWNER: 400,
  ROLE_NOT_FOUND: 400,
  TEAM_NOT_FOUND: 404,
  MEMBER_NOT_FOUND: 404,
  ORGANIZATION_TWO_FACTOR_REQUIRED: 403,
  ORGANIZATION_IP_NOT_ALLOWED: 403,
  ORGANIZATION_SESSION_TOO_OLD: 403,
  ALREADY_INVITED: 409,
  ROLE_IN_USE: 400,
  ROLE_NAME_TAKEN: 409,
  ORGANIZATION_SSO_REQUIRED: 403,
}

/** A code from {@link ORGANIZATION_ERROR_CODES}. */
export type OrganizationErrorCode = keyof typeof ORGANIZATION_ERROR_CODES

const MESSAGES: Record<OrganizationErrorCode, string> = {
  ORGANIZATION_NOT_FOUND: 'The organization was not found.',
  PERMISSION_DENIED: 'Your role does not allow this.',
  SLUG_TAKEN: 'This slug is taken. Choose another.',
  ORGANIZATION_LIMIT_REACHED: 'You have reached the most organizations you can create.',
  MEMBERSHIP_LIMIT_REACHED: 'This organization has reached its member limit.',
  INVITATION_LIMIT_REACHED: 'This organization has too many pending invitations.',
  TEAM_LIMIT_REACHED: 'This organization has the most teams it can have.',
  INVITATION_NOT_FOUND: 'The invitation was not found or has expired.',
  ALREADY_MEMBER: 'This person is already a member.',
  LAST_OWNER: 'An organization needs at least one owner.',
  ROLE_NOT_FOUND: 'This role does not exist.',
  TEAM_NOT_FOUND: 'The team was not found.',
  MEMBER_NOT_FOUND: 'The member was not found.',
  ORGANIZATION_TWO_FACTOR_REQUIRED:
    'This organization requires two-factor sign-in. Turn it on first.',
  ORGANIZATION_IP_NOT_ALLOWED: 'This organization cannot be opened from your network.',
  ORGANIZATION_SESSION_TOO_OLD: 'Sign in again to open this organization.',
  ALREADY_INVITED: 'This person already has a pending invitation. Resend it instead.',
  ROLE_IN_USE: 'Members still hold this role, or an invitation offers it. Change those first.',
  ROLE_NAME_TAKEN: 'A role with this name already exists.',
  ORGANIZATION_SSO_REQUIRED: 'Sign in with your company account to open this organization.',
}

/** An {@link AuthwardError} with an organization code, its status and its message. */
export function orgError(code: OrganizationErrorCode, message?: string): AuthwardError {
  return new AuthwardError(code, {
    status: ORGANIZATION_ERROR_CODES[code],
    message: message ?? MESSAGES[code],
  })
}
