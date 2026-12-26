import type { AuthPlugin } from '@authward/core'
import { type ApiKeyUserEndpoints, apiKeyUserEndpoints } from './endpoints'
import { API_KEY_ERROR_CODES } from './errors'
import { apiKeySchema } from './schema'
import { type ApiKeyServerEndpoints, apiKeyServerEndpoints } from './server-endpoints'
import { disableKeysForUser, unlockKeysForUser } from './service'
import { resolveApiKey } from './settings'
import type { ApiKeyOptions } from './types'

/** Every API key route. */
export type ApiKeyEndpoints = ApiKeyUserEndpoints & ApiKeyServerEndpoints

/** Keys keep working only while a directory lets their owner in. */
const SCIM_DEPROVISION = new Set(['scim.user-deactivated', 'scim.user-removed'])

/**
 * API keys for scripts, services and AI agents. A key is shown once, stored only as a
 * SHA-256 hash with a short visible start, expires by default, holds only the permissions
 * it was given, and has its own request limit. Check keys on your server with
 * `auth.api.verifyApiKey`.
 * @example
 * apiKey({ grantablePermissions: { project: ['read'] } })
 */
export function apiKey(options: ApiKeyOptions = {}): AuthPlugin<ApiKeyEndpoints> {
  const settings = resolveApiKey(options)
  return {
    id: 'api-key',
    schema: apiKeySchema,
    credentials: { models: ['apiKey'] },
    endpoints: { ...apiKeyUserEndpoints(settings), ...apiKeyServerEndpoints(settings) },
    rateLimit: [
      { path: '/api-key/create', window: 60, max: 10 },
      { path: '/api-key/rotate', window: 60, max: 10 },
      { path: '/api-key/*', window: 60, max: 60 },
    ],
    $ERROR_CODES: API_KEY_ERROR_CODES,
    async onEvent(event, context) {
      if (!context || !event.userId) return
      if (SCIM_DEPROVISION.has(event.type)) await disableKeysForUser(context, event.userId)
      if (event.type === 'scim.user-reactivated') await unlockKeysForUser(context, event.userId)
    },
  }
}
