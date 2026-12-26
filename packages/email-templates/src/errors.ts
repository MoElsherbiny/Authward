import { AuthwardError } from '@authward/core'

/** Error codes thrown by this package. */
export const EMAIL_ERROR_CODES = {
  /** A link is not https, has a user name or password, or points outside the trusted origins. */
  EMAIL_LINK_NOT_ALLOWED: 400,
  /** A value the email needs is missing or malformed, such as the link or the code. */
  EMAIL_INVALID_VALUES: 400,
  /** A locale definition is malformed. */
  EMAIL_INVALID_LOCALE: 400,
  /** A sender option or a message address is malformed. */
  EMAIL_INVALID_MESSAGE: 400,
  /** The email provider refused the message or could not be reached. */
  EMAIL_SEND_FAILED: 502,
} as const

/** One of {@link EMAIL_ERROR_CODES}. */
export type EmailErrorCode = keyof typeof EMAIL_ERROR_CODES

/** Builds an error with a safe message. `cause` is logged, never sent to clients. */
export function emailError(code: EmailErrorCode, message: string, cause?: unknown): AuthwardError {
  return new AuthwardError(code, { status: EMAIL_ERROR_CODES[code], message, cause })
}
