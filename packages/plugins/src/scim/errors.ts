import { AuthwardError } from '@authward/core'

/** Error codes the SCIM setup routes add, with their HTTP status. */
export const SCIM_ERROR_CODES: {
  readonly SCIM_TOKEN_NOT_FOUND: 404
  readonly SCIM_LIMIT_REACHED: 400
  readonly SCIM_ORGANIZATION_NOT_FOUND: 404
} = {
  SCIM_TOKEN_NOT_FOUND: 404,
  SCIM_LIMIT_REACHED: 400,
  SCIM_ORGANIZATION_NOT_FOUND: 404,
}

/** One of {@link SCIM_ERROR_CODES}. */
export type ScimErrorCode = keyof typeof SCIM_ERROR_CODES

const MESSAGES: Record<ScimErrorCode, string> = {
  SCIM_TOKEN_NOT_FOUND: 'No such SCIM token.',
  SCIM_LIMIT_REACHED: 'This organization has reached its token limit. Delete an old token first.',
  SCIM_ORGANIZATION_NOT_FOUND: 'No such organization.',
}

/** An error with one of the SCIM codes. */
export function scimSetupError(code: ScimErrorCode): AuthwardError {
  return new AuthwardError(code, { status: SCIM_ERROR_CODES[code], message: MESSAGES[code] })
}
