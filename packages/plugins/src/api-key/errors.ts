import { AuthwardError } from '@authward/core'

/** Error codes the API key plugin adds, with their HTTP status. */
export const API_KEY_ERROR_CODES: {
  readonly API_KEY_NOT_FOUND: 404
  readonly API_KEY_LIMIT_REACHED: 400
  readonly API_KEY_PERMISSION_NOT_GRANTABLE: 403
  readonly API_KEY_EXPIRY_NOT_ALLOWED: 400
  readonly API_KEY_LOCKED: 403
  readonly API_KEY_TURNED_OFF: 400
  readonly API_KEY_EXPIRED: 400
} = {
  API_KEY_NOT_FOUND: 404,
  API_KEY_LIMIT_REACHED: 400,
  API_KEY_PERMISSION_NOT_GRANTABLE: 403,
  API_KEY_EXPIRY_NOT_ALLOWED: 400,
  API_KEY_LOCKED: 403,
  API_KEY_TURNED_OFF: 400,
  API_KEY_EXPIRED: 400,
}

/** A code from {@link API_KEY_ERROR_CODES}. */
export type ApiKeyErrorCode = keyof typeof API_KEY_ERROR_CODES

const MESSAGES: Record<ApiKeyErrorCode, string> = {
  API_KEY_NOT_FOUND: 'No API key of yours has this id.',
  API_KEY_LIMIT_REACHED: 'You have too many API keys. Delete one first.',
  API_KEY_PERMISSION_NOT_GRANTABLE: 'You cannot give a key this permission.',
  API_KEY_EXPIRY_NOT_ALLOWED: 'Choose when the key expires, within the allowed time.',
  API_KEY_LOCKED: 'An administrator turned this key off. Ask them, or make a new key.',
  API_KEY_TURNED_OFF: 'This key is turned off. Turn it on before you rotate it.',
  API_KEY_EXPIRED: 'This key has expired. Create a new key instead.',
}

/** An {@link AuthwardError} with an API key code, its status and its message. */
export function apiKeyError(code: ApiKeyErrorCode): AuthwardError {
  return new AuthwardError(code, { status: API_KEY_ERROR_CODES[code], message: MESSAGES[code] })
}
