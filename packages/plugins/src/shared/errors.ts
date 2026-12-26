import { AuthwardError } from '@authward/core'

/** Error codes the official plugins add, with their HTTP status. */
export const PLUGIN_ERROR_CODES: {
  readonly INVALID_TWO_FACTOR_CODE: 401
  readonly TWO_FACTOR_NOT_ENABLED: 400
  readonly INVALID_OTP: 400
  readonly TOO_MANY_ATTEMPTS: 429
  readonly INVALID_PHONE_NUMBER: 400
  readonly PHONE_NUMBER_NOT_ALLOWED: 403
  readonly CAPTCHA_REQUIRED: 400
  readonly CAPTCHA_FAILED: 403
  readonly ANONYMOUS_NOT_ALLOWED: 400
  readonly TOO_MANY_CODES: 429
  readonly PHONE_NUMBER_IN_USE: 409
  readonly INVALID_PHONE_NUMBER_OR_PASSWORD: 401
  readonly STEP_UP_REQUIRED: 403
  readonly INVALID_USERNAME: 400
  readonly USERNAME_TAKEN: 409
  readonly INVALID_USERNAME_OR_PASSWORD: 401
} = {
  INVALID_TWO_FACTOR_CODE: 401,
  TWO_FACTOR_NOT_ENABLED: 400,
  INVALID_OTP: 400,
  TOO_MANY_ATTEMPTS: 429,
  INVALID_PHONE_NUMBER: 400,
  PHONE_NUMBER_NOT_ALLOWED: 403,
  CAPTCHA_REQUIRED: 400,
  CAPTCHA_FAILED: 403,
  ANONYMOUS_NOT_ALLOWED: 400,
  TOO_MANY_CODES: 429,
  PHONE_NUMBER_IN_USE: 409,
  INVALID_PHONE_NUMBER_OR_PASSWORD: 401,
  STEP_UP_REQUIRED: 403,
  INVALID_USERNAME: 400,
  USERNAME_TAKEN: 409,
  INVALID_USERNAME_OR_PASSWORD: 401,
}

const MESSAGES: Record<PluginErrorCode, string> = {
  INVALID_TWO_FACTOR_CODE: 'The code is wrong or has expired.',
  TWO_FACTOR_NOT_ENABLED: 'Two-factor sign-in is not set up for this account.',
  INVALID_OTP: 'The code is wrong or has expired.',
  TOO_MANY_ATTEMPTS: 'Too many wrong codes. Ask for a new one.',
  INVALID_PHONE_NUMBER: 'Enter the phone number in international format, such as +14155550123.',
  PHONE_NUMBER_NOT_ALLOWED: 'Codes cannot be sent to this country.',
  CAPTCHA_REQUIRED: 'Complete the captcha and try again.',
  CAPTCHA_FAILED: 'The captcha check failed. Try again.',
  ANONYMOUS_NOT_ALLOWED: 'Anonymous users cannot do this. Create an account first.',
  TOO_MANY_CODES: 'Too many codes were sent. Try again later.',
  PHONE_NUMBER_IN_USE: 'This phone number belongs to another account.',
  INVALID_PHONE_NUMBER_OR_PASSWORD: 'The phone number or password is wrong.',
  STEP_UP_REQUIRED: 'Confirm it is you with your second factor first.',
  INVALID_USERNAME: 'Choose another username.',
  USERNAME_TAKEN: 'This username is taken.',
  INVALID_USERNAME_OR_PASSWORD: 'The username or password is wrong.',
}

/** A code from {@link PLUGIN_ERROR_CODES}. */
export type PluginErrorCode = keyof typeof PLUGIN_ERROR_CODES

/** An {@link AuthwardError} with a plugin code, its status and its message. */
export function pluginError(code: PluginErrorCode): AuthwardError {
  return new AuthwardError(code, { status: PLUGIN_ERROR_CODES[code], message: MESSAGES[code] })
}
