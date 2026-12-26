import { AuthwardError } from '@authward/core'

/** Error codes the SSO setup plugin adds, with their HTTP status. */
export const SSO_SETUP_ERROR_CODES: {
  readonly SSO_SETUP_UNAUTHORIZED: 401
  readonly SSO_SETUP_FORBIDDEN: 403
  readonly SSO_SETUP_NOT_FOUND: 404
  readonly SSO_SETUP_ISSUER_NOT_ALLOWED: 400
  readonly SSO_SETUP_LIMIT_REACHED: 400
  readonly SSO_SETUP_NOT_FINISHED: 409
  readonly SSO_SETUP_CHANGED: 409
} = {
  SSO_SETUP_UNAUTHORIZED: 401,
  SSO_SETUP_FORBIDDEN: 403,
  SSO_SETUP_NOT_FOUND: 404,
  SSO_SETUP_ISSUER_NOT_ALLOWED: 400,
  SSO_SETUP_LIMIT_REACHED: 400,
  SSO_SETUP_NOT_FINISHED: 409,
  SSO_SETUP_CHANGED: 409,
}

/** One of {@link SSO_SETUP_ERROR_CODES}. */
export type SsoSetupErrorCode = keyof typeof SSO_SETUP_ERROR_CODES

const MESSAGES: Record<SsoSetupErrorCode, string> = {
  SSO_SETUP_UNAUTHORIZED: 'This setup link is not valid. Ask your administrator for a new one.',
  SSO_SETUP_FORBIDDEN: 'Only an organization admin can manage setup links.',
  SSO_SETUP_NOT_FOUND: 'Not found.',
  SSO_SETUP_ISSUER_NOT_ALLOWED: 'Use the https address of a public identity provider.',
  SSO_SETUP_LIMIT_REACHED: 'This organization already has 3 working setup links. Stop one first.',
  SSO_SETUP_NOT_FINISHED:
    'This link still works, so the setup could change after you review it. Ask IT to press Finish.',
  SSO_SETUP_CHANGED: 'The setup changed after it was reviewed. Review it again before approving.',
}

/** An {@link AuthwardError} with an SSO setup code, its status and its message. */
export function setupError(code: SsoSetupErrorCode): AuthwardError {
  return new AuthwardError(code, { status: SSO_SETUP_ERROR_CODES[code], message: MESSAGES[code] })
}
