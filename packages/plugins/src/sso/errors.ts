import { AuthwardError } from '@authward/core'

/** Error codes the SSO plugin adds, with their HTTP status. */
export const SSO_ERROR_CODES: {
  readonly SSO_NOT_FOUND: 404
  readonly SSO_DOMAIN_TAKEN: 409
  readonly SSO_DOMAIN_NOT_VERIFIED: 400
  readonly SSO_EMAIL_NOT_ALLOWED: 403
  readonly SSO_LIMIT_REACHED: 400
  readonly SSO_PROVIDER_TAKEN: 409
  readonly SSO_INVALID_ROLE: 400
  readonly SSO_CHOOSE_CONNECTION: 400
  readonly SSO_ISSUER_INVALID: 400
  readonly SSO_EMAIL_NOT_VERIFIED: 403
  readonly SSO_REQUIRED: 403
} = {
  SSO_NOT_FOUND: 404,
  SSO_DOMAIN_TAKEN: 409,
  SSO_DOMAIN_NOT_VERIFIED: 400,
  SSO_EMAIL_NOT_ALLOWED: 403,
  SSO_LIMIT_REACHED: 400,
  SSO_PROVIDER_TAKEN: 409,
  SSO_INVALID_ROLE: 400,
  SSO_CHOOSE_CONNECTION: 400,
  SSO_ISSUER_INVALID: 400,
  SSO_EMAIL_NOT_VERIFIED: 403,
  SSO_REQUIRED: 403,
}

/** One of {@link SSO_ERROR_CODES}. */
export type SsoErrorCode = keyof typeof SSO_ERROR_CODES

const MESSAGES: Record<SsoErrorCode, string> = {
  SSO_NOT_FOUND: 'No single sign-on is set up for this.',
  SSO_DOMAIN_TAKEN: 'Another organization has already verified this domain.',
  SSO_DOMAIN_NOT_VERIFIED: 'The DNS record was not found. DNS changes can take a while to show.',
  SSO_EMAIL_NOT_ALLOWED: "Your email is not on one of this organization's verified domains.",
  SSO_LIMIT_REACHED: 'This organization has reached its limit.',
  SSO_PROVIDER_TAKEN: 'A connection with this id already exists.',
  SSO_INVALID_ROLE: 'A role mapping can only give the roles listed in assignableRoles.',
  SSO_CHOOSE_CONNECTION: 'This organization has more than one connection. Pass providerId.',
  SSO_ISSUER_INVALID: "The issuer's OpenID configuration could not be read, or it lists no keys.",
  SSO_EMAIL_NOT_VERIFIED:
    'Your identity provider says your email is not verified. Ask your IT team.',
  SSO_REQUIRED: 'Your company requires single sign-on. Sign in with your company account.',
}

/** An {@link AuthwardError} with an SSO code, its status and its message. */
export function ssoError(code: SsoErrorCode, message?: string): AuthwardError {
  return new AuthwardError(code, {
    status: SSO_ERROR_CODES[code],
    message: message ?? MESSAGES[code],
  })
}
