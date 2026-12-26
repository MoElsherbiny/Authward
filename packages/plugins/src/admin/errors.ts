import { AuthwardError } from '@authward/core'

/** Error codes the admin plugin adds, with their HTTP status. */
export const ADMIN_ERROR_CODES: {
  readonly ADMIN_PERMISSION_DENIED: 403
  readonly ADMIN_USER_NOT_FOUND: 404
  readonly ADMIN_SESSION_NOT_FOUND: 404
  readonly ADMIN_ROLE_NOT_FOUND: 400
  readonly CANNOT_ACT_ON_SELF: 400
  readonly CANNOT_IMPERSONATE_ADMIN: 403
  readonly IMPERSONATION_FORBIDDEN: 403
  readonly NOT_IMPERSONATING: 400
} = {
  ADMIN_PERMISSION_DENIED: 403,
  ADMIN_USER_NOT_FOUND: 404,
  ADMIN_SESSION_NOT_FOUND: 404,
  ADMIN_ROLE_NOT_FOUND: 400,
  CANNOT_ACT_ON_SELF: 400,
  CANNOT_IMPERSONATE_ADMIN: 403,
  IMPERSONATION_FORBIDDEN: 403,
  NOT_IMPERSONATING: 400,
}

/** A code from {@link ADMIN_ERROR_CODES}. */
export type AdminErrorCode = keyof typeof ADMIN_ERROR_CODES

const MESSAGES: Record<AdminErrorCode, string> = {
  ADMIN_PERMISSION_DENIED: 'You do not have permission to do this.',
  ADMIN_USER_NOT_FOUND: 'No user has this id.',
  ADMIN_SESSION_NOT_FOUND: 'This user has no session with this id.',
  ADMIN_ROLE_NOT_FOUND: 'This role does not exist.',
  CANNOT_ACT_ON_SELF: 'You cannot do this to your own account.',
  CANNOT_IMPERSONATE_ADMIN: 'Admins cannot be impersonated.',
  IMPERSONATION_FORBIDDEN: 'This is not allowed while you are signed in as another user.',
  NOT_IMPERSONATING: 'You are not signed in as another user.',
}

/** An {@link AuthwardError} with an admin code, its status and its message. */
export function adminError(code: AdminErrorCode): AuthwardError {
  return new AuthwardError(code, { status: ADMIN_ERROR_CODES[code], message: MESSAGES[code] })
}
