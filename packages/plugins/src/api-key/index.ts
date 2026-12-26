/**
 * API keys.
 * @packageDocumentation
 */

export type {
  ApiKeyPage,
  ApiKeyUserEndpoints,
  CreatedApiKey,
} from './endpoints'
export { API_KEY_ERROR_CODES, type ApiKeyErrorCode } from './errors'
export { type ApiKeyEndpoints, apiKey } from './plugin'
export type {
  ApiKeyIdBody,
  ApiKeysForQuery,
  CreateApiKeyBody,
  IssueApiKeyBody,
  ListApiKeysQuery,
  ManageApiKeyBody,
  RotateApiKeyBody,
  UpdateApiKeyBody,
  VerifyApiKeyBody,
} from './schemas'
export type { ApiKeyServerEndpoints } from './server-endpoints'
export type {
  ApiKeyAuthorization,
  ApiKeyFailure,
  ApiKeyOptions,
  ApiKeyOwner,
  ApiKeyPermissions,
  ApiKeyRateLimit,
  ApiKeyVerification,
  PublicApiKey,
} from './types'
