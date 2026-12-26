/** Error codes the privacy plugin adds, with their HTTP status. */
export const PRIVACY_ERROR_CODES: {
  readonly UNKNOWN_CONSENT: 400
  readonly CONSENT_REQUIRED: 400
  readonly USER_NOT_FOUND: 404
} = {
  UNKNOWN_CONSENT: 400,
  CONSENT_REQUIRED: 400,
  USER_NOT_FOUND: 404,
}

/** One of {@link PRIVACY_ERROR_CODES}. */
export type PrivacyErrorCode = keyof typeof PRIVACY_ERROR_CODES
