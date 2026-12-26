/** Every error code core can raise, with the HTTP status it maps to. */
export const ERROR_CODES: {
  readonly INVALID_OPTIONS: 500
  readonly VALIDATION_ERROR: 400
  readonly BAD_REQUEST: 400
  readonly UNAUTHORIZED: 401
  readonly FORBIDDEN: 403
  readonly INVALID_ORIGIN: 403
  readonly NOT_FOUND: 404
  readonly METHOD_NOT_ALLOWED: 405
  readonly CONFLICT: 409
  readonly PAYLOAD_TOO_LARGE: 413
  readonly UNSUPPORTED_MEDIA_TYPE: 415
  readonly TOO_MANY_REQUESTS: 429
  readonly INTERNAL_ERROR: 500
  readonly INVALID_EMAIL_OR_PASSWORD: 401
  readonly INVALID_PASSWORD: 400
  readonly USER_ALREADY_EXISTS: 422
  readonly EMAIL_NOT_VERIFIED: 403
  readonly INVALID_TOKEN: 400
  readonly PASSWORD_TOO_WEAK: 400
  readonly PASSWORD_REUSED: 400
  readonly PASSWORD_LEAKED: 400
  readonly SESSION_NOT_FRESH: 403
  readonly PASSWORD_ALREADY_SET: 409
  readonly INVALID_CALLBACK_URL: 400
  readonly FEATURE_DISABLED: 404
  readonly SIGN_IN_BLOCKED: 403
  readonly CHALLENGE_REQUIRED: 401
  readonly CHALLENGE_LOCKED: 403
  readonly PROVIDER_NOT_FOUND: 404
  readonly STATE_MISMATCH: 400
  readonly NO_CODE: 400
  readonly ACCESS_DENIED: 403
  readonly PROVIDER_ERROR: 502
  readonly TOKEN_EXCHANGE_FAILED: 502
  readonly INVALID_ID_TOKEN: 401
  readonly USER_INFO_FAILED: 502
  readonly EMAIL_NOT_FOUND: 400
  readonly ACCOUNT_NOT_LINKED: 409
  readonly SIGNUP_DISABLED: 403
  readonly ACCOUNT_ALREADY_LINKED: 409
  readonly LAST_ACCOUNT: 400
  readonly EMAIL_DOES_NOT_MATCH: 400
  readonly ACCOUNT_NOT_FOUND: 404
  readonly TOKEN_REFRESH_FAILED: 502
  readonly ACCESS_TOKEN_NOT_FOUND: 404
} = {
  INVALID_OPTIONS: 500,
  VALIDATION_ERROR: 400,
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  INVALID_ORIGIN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA_TYPE: 415,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_ERROR: 500,
  INVALID_EMAIL_OR_PASSWORD: 401,
  INVALID_PASSWORD: 400,
  USER_ALREADY_EXISTS: 422,
  EMAIL_NOT_VERIFIED: 403,
  INVALID_TOKEN: 400,
  PASSWORD_TOO_WEAK: 400,
  PASSWORD_REUSED: 400,
  PASSWORD_LEAKED: 400,
  SESSION_NOT_FRESH: 403,
  PASSWORD_ALREADY_SET: 409,
  INVALID_CALLBACK_URL: 400,
  FEATURE_DISABLED: 404,
  SIGN_IN_BLOCKED: 403,
  CHALLENGE_REQUIRED: 401,
  CHALLENGE_LOCKED: 403,
  PROVIDER_NOT_FOUND: 404,
  STATE_MISMATCH: 400,
  NO_CODE: 400,
  ACCESS_DENIED: 403,
  PROVIDER_ERROR: 502,
  TOKEN_EXCHANGE_FAILED: 502,
  INVALID_ID_TOKEN: 401,
  USER_INFO_FAILED: 502,
  EMAIL_NOT_FOUND: 400,
  ACCOUNT_NOT_LINKED: 409,
  SIGNUP_DISABLED: 403,
  ACCOUNT_ALREADY_LINKED: 409,
  LAST_ACCOUNT: 400,
  EMAIL_DOES_NOT_MATCH: 400,
  ACCOUNT_NOT_FOUND: 404,
  TOKEN_REFRESH_FAILED: 502,
  ACCESS_TOKEN_NOT_FOUND: 404,
} as const

/** A core error code. Plugins add their own codes as plain strings. */
export type CoreErrorCode = keyof typeof ERROR_CODES

/** Safe default messages. They never reveal secrets or whether an account exists. */
export const DEFAULT_MESSAGES: Readonly<Record<CoreErrorCode, string>> = {
  INVALID_OPTIONS: 'Authward options are invalid.',
  VALIDATION_ERROR: 'The request input is invalid.',
  BAD_REQUEST: 'The request could not be processed.',
  UNAUTHORIZED: 'You need to sign in.',
  FORBIDDEN: 'You do not have access to this.',
  INVALID_ORIGIN: 'This request came from a site that is not trusted.',
  NOT_FOUND: 'Not found.',
  METHOD_NOT_ALLOWED: 'This method is not allowed here.',
  CONFLICT: 'This conflicts with existing data.',
  PAYLOAD_TOO_LARGE: 'The request body is too large.',
  UNSUPPORTED_MEDIA_TYPE: 'Send JSON or a URL-encoded form.',
  TOO_MANY_REQUESTS: 'Too many requests. Try again later.',
  INTERNAL_ERROR: 'Something went wrong.',
  INVALID_EMAIL_OR_PASSWORD: 'The email or password is wrong.',
  INVALID_PASSWORD: 'The password is wrong.',
  USER_ALREADY_EXISTS: 'An account with this email already exists.',
  EMAIL_NOT_VERIFIED: 'Verify your email address first.',
  INVALID_TOKEN: 'This link is invalid or has expired.',
  PASSWORD_TOO_WEAK: 'Choose a stronger password.',
  PASSWORD_REUSED: 'Choose a password you have not used before.',
  PASSWORD_LEAKED: 'This password has appeared in a data breach. Choose another.',
  SESSION_NOT_FRESH: 'Confirm your password or sign in again to do this.',
  PASSWORD_ALREADY_SET: 'This account already has a password. Change it instead.',
  INVALID_CALLBACK_URL: 'The callback URL is not allowed.',
  FEATURE_DISABLED: 'This feature is not turned on.',
  SIGN_IN_BLOCKED: 'This sign-in was stopped for your safety. Try again later or contact support.',
  CHALLENGE_REQUIRED: 'Start the sign-in again to get a new code.',
  CHALLENGE_LOCKED: 'Too many wrong codes. Start the sign-in again.',
  PROVIDER_NOT_FOUND: 'This sign-in provider is not set up.',
  STATE_MISMATCH: 'The sign-in expired or was started in another browser. Try again.',
  NO_CODE: 'The provider did not send a sign-in code. Try again.',
  ACCESS_DENIED: 'The sign-in was cancelled at the provider.',
  PROVIDER_ERROR: 'The provider answered with an error.',
  TOKEN_EXCHANGE_FAILED: 'The provider did not accept the sign-in. Try again.',
  INVALID_ID_TOKEN: 'The provider sent an ID token that could not be verified.',
  USER_INFO_FAILED: 'The provider did not send your profile. Try again.',
  EMAIL_NOT_FOUND: 'The provider did not share an email address.',
  ACCOUNT_NOT_LINKED: 'An account with this email exists. Sign in to it, then link this provider.',
  SIGNUP_DISABLED: 'New accounts cannot be made with this provider.',
  ACCOUNT_ALREADY_LINKED: 'This provider account is linked to another user.',
  LAST_ACCOUNT: 'Add another way to sign in before removing this one.',
  EMAIL_DOES_NOT_MATCH: 'Link a provider account with the same email as yours.',
  ACCOUNT_NOT_FOUND: 'No linked account was found.',
  TOKEN_REFRESH_FAILED: 'The provider did not refresh the access token. Sign in again.',
  ACCESS_TOKEN_NOT_FOUND: 'No access token is stored for this account. Link it again.',
}
