import {
  AuthwardError,
  createEndpoint,
  type EndpointContext,
  emitEvent,
  requireSession,
} from '@authward/core'
import type { Get, Post, Status } from '../shared/endpoint-types'
import type { Page } from '../shared/page'
import { apiKeyError } from './errors'
import { reachableKey, reachableKeyAccess, requireOrganizationKeys } from './owner'
import {
  type ApiKeyIdBody,
  apiKeyIdBody,
  apiKeyIdQuery,
  type CreateApiKeyBody,
  createApiKeyBody,
  type ListApiKeysQuery,
  listApiKeysQuery,
  type RotateApiKeyBody,
  rotateApiKeyBody,
  type UpdateApiKeyBody,
  updateApiKeyBody,
} from './schemas'
import { expiryFor, keysOf, MODEL, newKey, storeKey, toPublic } from './service'
import { covers, mergePermissions } from './settings'
import type { ApiKeyRow, PublicApiKey, ResolvedApiKey } from './types'

/** What making or rotating a key returns. `key` is shown this once and never again. */
export interface CreatedApiKey {
  readonly key: string
  readonly apiKey: PublicApiKey
}

/** One page of keys. */
export interface ApiKeyPage extends Omit<Page<PublicApiKey>, 'items'> {
  readonly apiKeys: PublicApiKey[]
}

/** The routes a signed-in user calls for their own keys. */
export type ApiKeyUserEndpoints = {
  readonly createApiKey: Post<'/api-key/create', CreateApiKeyBody, CreatedApiKey>
  readonly listApiKeys: Get<'/api-key/list', ListApiKeysQuery, ApiKeyPage>
  readonly getApiKey: Get<'/api-key/get', ApiKeyIdBody, PublicApiKey>
  readonly updateApiKey: Post<'/api-key/update', UpdateApiKeyBody, PublicApiKey>
  readonly rotateApiKey: Post<'/api-key/rotate', RotateApiKeyBody, CreatedApiKey>
  readonly deleteApiKey: Post<'/api-key/delete', ApiKeyIdBody, Status>
}

type Signed = Awaited<ReturnType<typeof requireSession>>

/** Making or rotating a key needs a recent sign-in, like other new credentials. */
async function freshSession(ctx: EndpointContext): Promise<Signed> {
  const signed = await requireSession(ctx)
  const age = (ctx.context.now().getTime() - signed.session.createdAt.getTime()) / 1000
  if (age > ctx.context.resolved.session.freshAge) throw new AuthwardError('SESSION_NOT_FRESH')
  return signed
}

async function log(
  ctx: EndpointContext,
  type: string,
  signed: Signed,
  { id, organizationId }: Pick<PublicApiKey, 'id' | 'organizationId'>,
): Promise<void> {
  await emitEvent(ctx, {
    type,
    userId: signed.user.id,
    sessionId: signed.session.id,
    detail: { keyId: id, ...(organizationId ? { organizationId } : {}) },
  })
}

/** The organization's keys when one is named, and the signed-in user's own otherwise. */
async function listKeys(ctx: EndpointContext<unknown, ListApiKeysQuery>) {
  const { user } = await requireSession(ctx)
  const { organizationId, ...page } = ctx.query
  if (!organizationId) return keysOf(ctx.context, { userId: user.id }, page)
  await requireOrganizationKeys(ctx, organizationId, 'read')
  return keysOf(ctx.context, { organizationId }, page)
}

const byId = (id: string) => [{ field: 'id', value: id }]

async function checkRotatable(
  ctx: EndpointContext,
  settings: ResolvedApiKey,
  signed: Signed,
  row: ApiKeyRow,
  role: string | null,
): Promise<number> {
  if (!row.enabled) throw apiKeyError('API_KEY_TURNED_OFF')
  const now = ctx.context.now().getTime()
  if (row.expiresAt !== null && row.expiresAt.getTime() <= now) throw apiKeyError('API_KEY_EXPIRED')
  const owner = { user: signed.user, organizationId: row.organizationId, role }
  const allowed = mergePermissions(
    settings.defaultPermissions,
    await settings.grantablePermissions(owner),
  )
  if (!covers(allowed, row.permissions ?? {})) throw apiKeyError('API_KEY_PERMISSION_NOT_GRANTABLE')
  return now
}

function previousExpiry(row: ApiKeyRow, now: number, gracePeriod: number): Date | null {
  if (gracePeriod <= 0) return null
  const graceEnd = now + gracePeriod * 1000
  return new Date(row.expiresAt !== null ? Math.min(graceEnd, row.expiresAt.getTime()) : graceEnd)
}

/**
 * The routes for a user's own keys, and for an organization's keys when their role there
 * allows it. Any other key always reads as not found.
 */
export function apiKeyUserEndpoints(settings: ResolvedApiKey): ApiKeyUserEndpoints {
  return {
    /**
     * Creates an API key for the signed-in user, or for an organization with `organizationId`.
     * The full key is shown once, in this response only.
     */
    createApiKey: createEndpoint(
      '/api-key/create',
      { method: 'POST', stepUp: true, body: createApiKeyBody },
      async (ctx): Promise<CreatedApiKey> => {
        const signed = await freshSession(ctx)
        const organizationId = ctx.body.organizationId ?? null
        const role = organizationId
          ? (await requireOrganizationKeys(ctx, organizationId, 'create')).role
          : null
        const asked = ctx.body.permissions ?? {}
        const owner = { user: signed.user, organizationId, role }
        if (!covers(await settings.grantablePermissions(owner), asked))
          throw apiKeyError('API_KEY_PERMISSION_NOT_GRANTABLE')
        const created = await storeKey(ctx, settings, {
          userId: signed.user.id,
          organizationId,
          name: ctx.body.name,
          permissions: mergePermissions(settings.defaultPermissions, asked),
          expiresAt: expiryFor(ctx.context, settings, ctx.body.expiresIn),
          rateLimit: settings.rateLimit,
        })
        await log(ctx, 'api-key.created', signed, created.apiKey)
        return created
      },
    ),
    /** Lists API keys by name and first characters, a page at a time. */
    listApiKeys: createEndpoint(
      '/api-key/list',
      { method: 'GET', blockImpersonation: true, query: listApiKeysQuery },
      async (ctx): Promise<ApiKeyPage> => {
        const { items, ...page } = await listKeys(ctx)
        return { apiKeys: items, ...page }
      },
    ),
    /** Returns one API key, without the secret. */
    getApiKey: createEndpoint(
      '/api-key/get',
      { method: 'GET', blockImpersonation: true, query: apiKeyIdQuery },
      async (ctx): Promise<PublicApiKey> =>
        toPublic(await reachableKey(ctx, ctx.query.keyId, 'read')),
    ),
    /** Renames a key, or turns it off or on. */
    updateApiKey: createEndpoint(
      '/api-key/update',
      { method: 'POST', blockImpersonation: true, body: updateApiKeyBody },
      async (ctx): Promise<PublicApiKey> => {
        const signed = await requireSession(ctx)
        const row = await reachableKey(ctx, ctx.body.keyId, 'update')
        const { name, enabled } = ctx.body
        const locked = row.disabledBy === 'operator' || row.disabledBy === 'directory'
        if (enabled && locked) throw apiKeyError('API_KEY_LOCKED')
        const change: Record<string, unknown> = {}
        if (name !== undefined) change.name = name
        if (enabled !== undefined && !locked) {
          change.enabled = enabled
          change.disabledBy = enabled ? null : 'owner'
        }
        const updated = await ctx.context.store.update<ApiKeyRow>(MODEL, byId(row.id), change)
        await log(ctx, 'api-key.updated', signed, row)
        return toPublic(updated ?? row)
      },
    ),
    /**
     * Replaces a key's secret and starts its life anew. The old secret stops working at once,
     * or after `gracePeriod` seconds, so a deployment can catch up.
     */
    rotateApiKey: createEndpoint(
      '/api-key/rotate',
      { method: 'POST', stepUp: true, body: rotateApiKeyBody },
      async (ctx): Promise<CreatedApiKey> => {
        const signed = await freshSession(ctx)
        const { row, role } = await reachableKeyAccess(ctx, ctx.body.keyId, 'update')
        const now = await checkRotatable(ctx, settings, signed, row, role)
        const { expiresIn, gracePeriod = 0 } = ctx.body
        const endless = expiresIn === undefined && row.expiresAt === null && settings.allowNoExpiry
        const previousExpiresAt = previousExpiry(row, now, gracePeriod)
        const made = await newKey(settings)
        const updated = await ctx.context.store.update<ApiKeyRow>(MODEL, byId(row.id), {
          keyHash: made.keyHash,
          start: made.start,
          expiresAt: endless ? null : expiryFor(ctx.context, settings, expiresIn),
          previousKeyHash: previousExpiresAt ? row.keyHash : null,
          previousExpiresAt,
        })
        await log(ctx, 'api-key.rotated', signed, row)
        return { key: made.key, apiKey: toPublic(updated ?? row) }
      },
    ),
    /** Deletes an API key. */
    deleteApiKey: createEndpoint(
      '/api-key/delete',
      { method: 'POST', blockImpersonation: true, body: apiKeyIdBody },
      async (ctx): Promise<Status> => {
        const signed = await requireSession(ctx)
        const row = await reachableKey(ctx, ctx.body.keyId, 'delete')
        await ctx.context.store.delete(MODEL, byId(row.id))
        await log(ctx, 'api-key.deleted', signed, row)
        return { status: true }
      },
    ),
  }
}
