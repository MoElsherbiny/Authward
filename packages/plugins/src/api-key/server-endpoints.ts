import {
  type AuthContext,
  AuthwardError,
  createEndpoint,
  type EndpointContext,
  emitEvent,
} from '@authward/core'
import type { Get, Post } from '../shared/endpoint-types'
import type { Page } from '../shared/page'
import type { CreatedApiKey } from './endpoints'
import {
  type ApiKeyIdBody,
  type ApiKeysForQuery,
  apiKeyIdBody,
  apiKeysForQuery,
  type IssueApiKeyBody,
  issueApiKeyBody,
  type ManageApiKeyBody,
  manageApiKeyBody,
  type VerifyApiKeyBody,
  verifyApiKeyBody,
} from './schemas'
import { expiryFor, findKeyById, keysOf, lockKey, MODEL, storeKey, toPublic } from './service'
import type { ApiKeyRow, ApiKeyVerification, PublicApiKey, ResolvedApiKey } from './types'
import { verifyKey } from './verify'

/** Routes that exist on `auth.api` only, never over HTTP. */
export type ApiKeyServerEndpoints = {
  readonly issueApiKey: Post<'/api-key/issue', IssueApiKeyBody, CreatedApiKey, true>
  readonly listApiKeysFor: Get<'/api-key/list-for', ApiKeysForQuery, Page<PublicApiKey>, true>
  readonly revokeApiKey: Post<'/api-key/revoke', ApiKeyIdBody, PublicApiKey, true>
  readonly manageApiKey: Post<'/api-key/manage', ManageApiKeyBody, PublicApiKey, true>
  readonly verifyApiKey: Post<'/api-key/verify', VerifyApiKeyBody, ApiKeyVerification, true>
}

async function requireOwner(
  ctx: EndpointContext,
  userId: string | null,
  organizationId: string | null,
): Promise<void> {
  const [model, id] = organizationId ? ['organization', organizationId] : ['user', userId]
  if (model === 'organization' && !ctx.context.schema.organization)
    throw new AuthwardError('FEATURE_DISABLED')
  if (!(await ctx.context.store.findOne(model, [{ field: 'id', value: id }])))
    throw new AuthwardError('NOT_FOUND', { message: `No ${model} has this id.` })
}

function emitKeyEvent(
  ctx: EndpointContext,
  { type, key }: { readonly type: string; readonly key: PublicApiKey },
): Promise<void> {
  const { organizationId } = key
  return emitEvent(ctx, {
    type,
    userId: key.userId,
    detail: { keyId: key.id, ...(organizationId ? { organizationId } : {}), byServer: true },
  })
}

/** The columns an operator's change writes. */
function managedChange(
  context: AuthContext,
  settings: ResolvedApiKey,
  body: ManageApiKeyBody,
): Record<string, unknown> {
  const { name, enabled, expiresIn, permissions, rateLimit } = body
  const change: Record<string, unknown> = {}
  if (name !== undefined) change.name = name
  if (permissions !== undefined) change.permissions = permissions
  if (expiresIn !== undefined) change.expiresAt = expiryFor(context, settings, expiresIn)
  if (enabled !== undefined)
    Object.assign(change, { enabled, disabledBy: enabled ? null : 'operator' })
  if (rateLimit !== undefined)
    Object.assign(change, {
      rateLimitWindow: rateLimit?.window ?? null,
      rateLimitMax: rateLimit?.max ?? null,
    })
  return change
}

/** Server-only routes: issue, list, change and revoke any key, and check a key. */
export function apiKeyServerEndpoints(settings: ResolvedApiKey): ApiKeyServerEndpoints {
  return {
    /**
     * Server only: issues a key for any user or organization with any permissions, such as from a
     * provisioning job.
     */
    issueApiKey: createEndpoint(
      '/api-key/issue',
      { method: 'POST', body: issueApiKeyBody, serverOnly: true },
      async (ctx): Promise<CreatedApiKey> => {
        const { body } = ctx
        const userId = body.userId ?? null
        const organizationId = body.organizationId ?? null
        await requireOwner(ctx, userId, organizationId)
        const created = await storeKey(ctx, settings, {
          userId,
          organizationId,
          name: body.name,
          permissions: body.permissions ?? settings.defaultPermissions,
          expiresAt: expiryFor(ctx.context, settings, body.expiresIn),
          rateLimit: body.rateLimit === undefined ? settings.rateLimit : (body.rateLimit ?? false),
        })
        await emitKeyEvent(ctx, { type: 'api-key.created', key: created.apiKey })
        return created
      },
    ),
    /** Server only: lists the keys of any user or organization, such as in an incident. */
    listApiKeysFor: createEndpoint(
      '/api-key/list-for',
      { method: 'GET', query: apiKeysForQuery, serverOnly: true },
      (ctx): Promise<Page<PublicApiKey>> => {
        const { userId, organizationId, ...page } = ctx.query
        const owner = organizationId ? { organizationId } : { userId: userId ?? '' }
        return keysOf(ctx.context, owner, page)
      },
    ),
    /** Server only: turns any key off at once. Its owner can't turn it on again. */
    revokeApiKey: createEndpoint(
      '/api-key/revoke',
      { method: 'POST', body: apiKeyIdBody, serverOnly: true },
      async (ctx): Promise<PublicApiKey> => {
        const key = toPublic(await lockKey(ctx.context, ctx.body.keyId))
        await emitKeyEvent(ctx, { type: 'api-key.revoked', key })
        return key
      },
    ),
    /** Server only: changes any key's name, state, expiry, permissions or limit. */
    manageApiKey: createEndpoint(
      '/api-key/manage',
      { method: 'POST', body: manageApiKeyBody, serverOnly: true },
      async (ctx): Promise<PublicApiKey> => {
        const row = await findKeyById(ctx.context, ctx.body.keyId)
        const change = managedChange(ctx.context, settings, ctx.body)
        const where = [{ field: 'id', value: row.id }]
        const updated = await ctx.context.store.update<ApiKeyRow>(MODEL, where, change)
        const key = toPublic(updated ?? row)
        await emitKeyEvent(ctx, { type: 'api-key.updated', key })
        return key
      },
    ),
    /**
     * Server only: checks a key and returns its owner and permissions, counting it against the
     * key's rate limit.
     */
    verifyApiKey: createEndpoint(
      '/api-key/verify',
      { method: 'POST', body: verifyApiKeyBody, serverOnly: true },
      (ctx): Promise<ApiKeyVerification> =>
        verifyKey(ctx.context, settings, ctx.body.key, ctx.body.permissions),
    ),
  }
}
