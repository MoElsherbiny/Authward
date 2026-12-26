import { AuthwardError } from '@authward/core'

/** Error codes the passkey plugin adds, with their HTTP status. */
export const PASSKEY_ERROR_CODES: {
  readonly PASSKEY_NOT_FOUND: 404
  readonly PASSKEY_VERIFICATION_FAILED: 400
  readonly PASSKEY_CHALLENGE_EXPIRED: 400
  readonly TOO_MANY_PASSKEYS: 400
  readonly STEP_UP_REQUIRED: 403
  readonly PASSKEY_NOT_ALLOWED: 403
} = {
  PASSKEY_NOT_FOUND: 404,
  PASSKEY_VERIFICATION_FAILED: 400,
  PASSKEY_CHALLENGE_EXPIRED: 400,
  TOO_MANY_PASSKEYS: 400,
  STEP_UP_REQUIRED: 403,
  PASSKEY_NOT_ALLOWED: 403,
}

const MESSAGES: Record<keyof typeof PASSKEY_ERROR_CODES, string> = {
  PASSKEY_NOT_FOUND: 'This passkey is not registered.',
  PASSKEY_VERIFICATION_FAILED: 'The passkey could not be verified.',
  PASSKEY_CHALLENGE_EXPIRED: 'The passkey prompt expired. Try again.',
  TOO_MANY_PASSKEYS: 'Remove a passkey before adding another.',
  STEP_UP_REQUIRED: 'Confirm it is you with your second factor first.',
  PASSKEY_NOT_ALLOWED: 'This kind of passkey is not accepted here.',
}

/** An {@link AuthwardError} with a passkey code, its status and its message. */
export function passkeyError(code: keyof typeof PASSKEY_ERROR_CODES): AuthwardError {
  return new AuthwardError(code, { status: PASSKEY_ERROR_CODES[code], message: MESSAGES[code] })
}
