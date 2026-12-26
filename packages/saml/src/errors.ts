import { AuthwardError } from '@authward/core'

/** Error codes the SAML plugin adds, with their HTTP status. */
export const SAML_ERROR_CODES: {
  readonly SAML_NOT_FOUND: 404
  readonly SAML_PROVIDER_TAKEN: 409
  readonly SAML_LIMIT_REACHED: 400
  readonly SAML_INVALID_ROLE: 400
  readonly SAML_INVALID_CERTIFICATE: 400
  readonly SAML_INVALID_METADATA: 400
  readonly SAML_INVALID_RESPONSE: 400
  readonly SAML_REQUEST_MISMATCH: 400
  readonly SAML_IDP_INITIATED_DISABLED: 400
  readonly SAML_NO_SUBJECT: 400
  readonly SAML_CHOOSE_CONNECTION: 400
  readonly SAML_EMAIL_NOT_ALLOWED: 403
  readonly SAML_SIGNING_KEY_REQUIRED: 400
  readonly SAML_INVALID_LOGOUT: 400
} = {
  SAML_NOT_FOUND: 404,
  SAML_PROVIDER_TAKEN: 409,
  SAML_LIMIT_REACHED: 400,
  SAML_INVALID_ROLE: 400,
  SAML_INVALID_CERTIFICATE: 400,
  SAML_INVALID_METADATA: 400,
  SAML_INVALID_RESPONSE: 400,
  SAML_REQUEST_MISMATCH: 400,
  SAML_IDP_INITIATED_DISABLED: 400,
  SAML_NO_SUBJECT: 400,
  SAML_CHOOSE_CONNECTION: 400,
  SAML_EMAIL_NOT_ALLOWED: 403,
  SAML_SIGNING_KEY_REQUIRED: 400,
  SAML_INVALID_LOGOUT: 400,
}

/** One of {@link SAML_ERROR_CODES}. */
export type SamlErrorCode = keyof typeof SAML_ERROR_CODES

const MESSAGES: Record<SamlErrorCode, string> = {
  SAML_NOT_FOUND: 'No SAML sign-in is set up for this.',
  SAML_PROVIDER_TAKEN: 'A connection with this id already exists.',
  SAML_LIMIT_REACHED: 'This organization has reached its limit of SAML connections.',
  SAML_INVALID_ROLE: 'A role mapping can only give the roles listed in assignableRoles.',
  SAML_INVALID_CERTIFICATE: 'A certificate is not a valid PEM X.509 certificate.',
  SAML_INVALID_METADATA: 'The metadata could not be read, or it lists no SSO URL or certificate.',
  SAML_INVALID_RESPONSE: 'The sign-in response from your identity provider was not accepted.',
  SAML_REQUEST_MISMATCH: 'This sign-in was started in another browser or has expired. Try again.',
  SAML_IDP_INITIATED_DISABLED: 'Start the sign-in from this app, not from the identity provider.',
  SAML_NO_SUBJECT: 'The identity provider sent no stable user id.',
  SAML_CHOOSE_CONNECTION: 'This organization has more than one SAML connection. Pass providerId.',
  SAML_EMAIL_NOT_ALLOWED: "Your email is not on one of this organization's verified domains.",
  SAML_SIGNING_KEY_REQUIRED:
    "This identity provider wants signed requests. Set the saml plugin's signingKeys first.",
  SAML_INVALID_LOGOUT: 'The sign-out message from your identity provider was not accepted.',
}

/** An {@link AuthwardError} with a SAML code, its status and its message. */
export function samlError(code: SamlErrorCode): AuthwardError {
  return new AuthwardError(code, { status: SAML_ERROR_CODES[code], message: MESSAGES[code] })
}
