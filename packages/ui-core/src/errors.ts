import type { ClientError } from '@authward/client'
import type { FlowError, MessageKey } from './types'

const KEYS: Readonly<Record<string, MessageKey>> = {
  INVALID_EMAIL_OR_PASSWORD: 'errors.invalidCredentials',
  INVALID_PASSWORD: 'errors.invalidPassword',
  EMAIL_NOT_VERIFIED: 'errors.emailNotVerified',
  USER_ALREADY_EXISTS: 'errors.accountExists',
  INVALID_TOKEN: 'errors.linkExpired',
  PASSWORD_TOO_WEAK: 'errors.passwordWeak',
  PASSWORD_REUSED: 'errors.passwordReused',
  PASSWORD_LEAKED: 'errors.passwordLeaked',
  SIGN_IN_BLOCKED: 'errors.signInBlocked',
  CHALLENGE_LOCKED: 'errors.tooManyAttempts',
  TOO_MANY_ATTEMPTS: 'errors.tooManyAttempts',
  TOO_MANY_REQUESTS: 'errors.rateLimited',
  INVALID_TWO_FACTOR_CODE: 'errors.invalidCode',
  INVALID_OTP: 'errors.invalidCode',
  INVALID_USER_CODE: 'errors.invalidUserCode',
  SIGNUP_DISABLED: 'errors.signUpDisabled',
  FEATURE_DISABLED: 'errors.unavailable',
  SESSION_NOT_FRESH: 'errors.signInAgain',
  UNAUTHORIZED: 'errors.signInAgain',
  NETWORK_ERROR: 'errors.network',
  VALIDATION_ERROR: 'errors.checkFields',
  ACCESS_DENIED: 'errors.accessDenied',
  STATE_MISMATCH: 'errors.startAgain',
  NO_CODE: 'errors.providerFailed',
  PROVIDER_ERROR: 'errors.providerFailed',
  PROVIDER_NOT_FOUND: 'errors.unavailable',
  TOKEN_EXCHANGE_FAILED: 'errors.providerFailed',
  INVALID_ID_TOKEN: 'errors.providerFailed',
  USER_INFO_FAILED: 'errors.providerFailed',
  EMAIL_NOT_FOUND: 'errors.providerNoEmail',
  EMAIL_DOES_NOT_MATCH: 'errors.providerOtherEmail',
  ACCOUNT_NOT_LINKED: 'errors.accountNotLinked',
  ACCOUNT_ALREADY_LINKED: 'errors.accountAlreadyLinked',
  LAST_ACCOUNT: 'errors.lastSignInMethod',
  SSO_NOT_FOUND: 'errors.ssoNotFound',
  SAML_NOT_FOUND: 'errors.ssoNotFound',
  SSO_CHOOSE_CONNECTION: 'errors.ssoNotFound',
  SAML_CHOOSE_CONNECTION: 'errors.ssoNotFound',
  SSO_EMAIL_NOT_ALLOWED: 'errors.ssoEmail',
  SAML_EMAIL_NOT_ALLOWED: 'errors.ssoEmail',
  INVALID_USERNAME_OR_PASSWORD: 'errors.invalidCredentials',
  INVALID_PHONE_NUMBER: 'fields.invalidPhone',
  PHONE_NUMBER_NOT_ALLOWED: 'errors.phoneNotAllowed',
  CHALLENGE_REQUIRED: 'errors.startAgain',
  STEP_UP_REQUIRED: 'errors.confirmIdentity',
  PASSWORD_ALREADY_SET: 'errors.passwordAlreadySet',
  TWO_FACTOR_REQUIRED: 'errors.confirmIdentity',
  SIGN_IN_CANCELLED: 'errors.accessDenied',
  SIGN_IN_FAILED: 'errors.providerFailed',
  BROWSER_FAILED: 'errors.providerFailed',
  INVALID_CALLBACK: 'errors.startAgain',
  NOT_CONFIGURED: 'errors.unavailable',
  TOKEN_STORAGE_FAILED: 'errors.tokenStorage',
  PASSKEY_PROMPT_FAILED: 'errors.passkeyPrompt',
  TOO_MANY_PASSKEYS: 'errors.tooManyPasskeys',
  SLUG_TAKEN: 'errors.slugTaken',
  ALREADY_MEMBER: 'errors.alreadyMember',
  ALREADY_INVITED: 'errors.alreadyInvited',
  LAST_OWNER: 'errors.lastOwner',
  PERMISSION_DENIED: 'errors.permissionDenied',
  INVITATION_NOT_FOUND: 'errors.invitationNotFound',
  INVITATION_LIMIT_REACHED: 'errors.limitReached',
  MEMBERSHIP_LIMIT_REACHED: 'errors.limitReached',
  ORGANIZATION_LIMIT_REACHED: 'errors.limitReached',
  TEAM_LIMIT_REACHED: 'errors.limitReached',
  API_KEY_LIMIT_REACHED: 'errors.limitReached',
  ORGANIZATION_TWO_FACTOR_REQUIRED: 'errors.orgTwoFactor',
  ORGANIZATION_SESSION_TOO_OLD: 'errors.signInAgain',
  ORGANIZATION_IP_NOT_ALLOWED: 'errors.ipNotAllowed',
}

/** The fallback key for any code the UI doesn't know. */
export const GENERIC_ERROR: MessageKey = 'errors.generic'

/**
 * Turns a client error into something a view can show. Raw server messages are dropped:
 * they are English only and may change, and the code is enough to pick the wording.
 */
export function toFlowError(
  error: ClientError,
  retryAfter: number | undefined = error.retryAfter,
): FlowError {
  const status = error.status
  const key = KEYS[error.code] ?? (status === 429 ? KEYS.TOO_MANY_REQUESTS : undefined)
  return {
    code: error.code,
    status,
    message: key ?? GENERIC_ERROR,
    ...(retryAfter === undefined ? {} : { retryAfter }),
  }
}

/** A thrown value that isn't a client error, such as a bug in a callback. */
export function unexpectedError(): FlowError {
  return { code: 'UNEXPECTED', status: 0, message: GENERIC_ERROR }
}

/**
 * The error a redirect brought back in `?error=`, such as `state_mismatch`. Only the code is
 * used, to pick the wording: nothing from the address is ever shown.
 */
export function errorFromQuery(value: string | null | undefined): FlowError | null {
  if (!value) return null
  const code = /^[a-z0-9_]{1,64}$/i.test(value) ? value.toUpperCase() : 'UNKNOWN_ERROR'
  return { code, status: 0, message: KEYS[code] ?? GENERIC_ERROR }
}
