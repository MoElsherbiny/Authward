import { AuthwardError, createEndpoint, type EndpointContext } from '@authward/core'
import { findKeyById, keysOf, lockKey, toPublic } from '../api-key/service'
import type { PublicApiKey } from '../api-key/types'
import type { Get, Post } from '../shared/endpoint-types'
import type { Page } from '../shared/page'
import {
  type AdminApiKeyBody,
  type AdminApiKeysQuery,
  adminApiKeyBody,
  adminApiKeysQuery,
} from './schemas'
import { audit, requireAdmin, targetUser } from './service'
import type { ResolvedAdmin } from './types'

/** The admin routes for API keys. They need the `apiKey` plugin. */
export type AdminApiKeyEndpoints = {
  readonly listUserApiKeys: Get<'/admin/list-api-keys', AdminApiKeysQuery, Page<PublicApiKey>>
  readonly revokeUserApiKey: Post<'/admin/revoke-api-key', AdminApiKeyBody, PublicApiKey>
}

function requireApiKeys({ context }: EndpointContext): void {
  if (!context.schema.apiKey) throw new AuthwardError('FEATURE_DISABLED')
}

/** Builds the admin routes that list and turn off a user's API keys. */
export function adminApiKeyEndpoints(settings: ResolvedAdmin): AdminApiKeyEndpoints {
  return {
    /** Lists a user's API keys, by name and first characters. */
    listUserApiKeys: createEndpoint(
      '/admin/list-api-keys',
      { method: 'GET', query: adminApiKeysQuery },
      async (ctx): Promise<Page<PublicApiKey>> => {
        const caller = await requireAdmin(ctx, settings, 'api-key:list')
        requireApiKeys(ctx)
        const { userId, ...page } = ctx.query
        const target = await targetUser(ctx, settings, caller, userId)
        return keysOf(ctx.context, { userId: target.id }, page)
      },
    ),
    /** Turns a key off at once, such as a leaked one. Its owner can't turn it on again. */
    revokeUserApiKey: createEndpoint(
      '/admin/revoke-api-key',
      { method: 'POST', blockImpersonation: true, body: adminApiKeyBody },
      async (ctx): Promise<PublicApiKey> => {
        const caller = await requireAdmin(ctx, settings, 'api-key:revoke')
        requireApiKeys(ctx)
        const row = await findKeyById(ctx.context, ctx.body.keyId)
        if (row.userId) await targetUser(ctx, settings, caller, row.userId)
        const key = toPublic(await lockKey(ctx.context, row.id))
        const { id, organizationId, createdBy } = key
        await audit(ctx, 'api-key-revoked', caller, key.userId ?? createdBy ?? caller.user.id, {
          keyId: id,
          ...(organizationId ? { organizationId } : {}),
        })
        return key
      },
    ),
  }
}
