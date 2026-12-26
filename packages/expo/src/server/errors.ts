import { AuthwardError } from '@authward/core'

/** Error codes the Expo plugin adds, with their HTTP status. */
export const EXPO_ERROR_CODES: {
  readonly EXPO_INVALID_CALLBACK: 400
  readonly EXPO_INVALID_CHALLENGE: 400
  readonly EXPO_INVALID_CODE: 400
  readonly EXPO_INVALID_FLOW: 400
} = {
  EXPO_INVALID_CALLBACK: 400,
  EXPO_INVALID_CHALLENGE: 400,
  EXPO_INVALID_CODE: 400,
  EXPO_INVALID_FLOW: 400,
}

/** One of {@link EXPO_ERROR_CODES}. */
export type ExpoErrorCode = keyof typeof EXPO_ERROR_CODES

const MESSAGES: Record<ExpoErrorCode, string> = {
  EXPO_INVALID_CALLBACK: 'The app link is not one of the allowed schemes or trusted origins.',
  EXPO_INVALID_CHALLENGE: 'The PKCE challenge must be 43 base64url characters.',
  EXPO_INVALID_CODE: 'This sign-in code is unknown, used, expired or for another app.',
  EXPO_INVALID_FLOW: 'This sign-in is unknown or took too long. Start it again in the app.',
}

/** An {@link AuthwardError} with an Expo code, its status and its message. */
export function expoError(code: ExpoErrorCode): AuthwardError {
  return new AuthwardError(code, { status: EXPO_ERROR_CODES[code], message: MESSAGES[code] })
}
