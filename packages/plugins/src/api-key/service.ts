import {
  type AuthContext,
  bytesToBase64Url,
  type EndpointContext,
  hashToken,
  randomBytes,
} from '@authward/core'
import { eq } from '../shared/endpoint-types'
import { type Page, type PageInput, pageOf } from '../shared/page'
import { apiKeyError } from './errors'
import type { ApiKeyPermissions, ApiKeyRow, PublicApiKey, ResolvedApiKey } from './types'

/** The table name. */
export const MODEL = 'apiKey'
const KEY_BYTES = 32

/** A new key and what is stored for it. */
export interface NewKey {
  readonly key: string
  readonly keyHash: string
  readonly start: string
}

/** Makes a key: the prefix and 256 random bits. */
export async function newKey(settings: ResolvedApiKey): Promise<NewKey> {
  const key = `${settings.prefix}${bytesToBase64Url(randomBytes(KEY_BYTES))}`
  return { key, keyHash: await hashToken(key), start: key.slice(0, settings.prefix.length + 4) }
}

/** A row as it is shown, without its hash or rate-limit counters. */
export function toPublic(row: ApiKeyRow): PublicApiKey {
  const limited = row.rateLimitWindow !== null && row.rateLimitMax !== null
  return {
    id: row.id,
    userId: row.userId ?? null,
    organizationId: row.organizationId ?? null,
    createdBy: row.createdBy ?? null,
    name: row.name,
    start: row.start,
    permissions: row.permissions ?? {},
    enabled: row.enabled,
    disabledBy: row.disabledBy ?? null,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    requestCount: row.requestCount,
    rateLimit: limited
      ? { window: Number(row.rateLimitWindow), max: Number(row.rateLimitMax) }
      : null,
    createdAt: row.createdAt,
  }
}

/** One page of the keys of a user or an organization, newest first. */
export async function keysOf(
  context: AuthContext,
  owner: { readonly userId: string } | { readonly organizationId: string },
  page: PageInput = { limit: 1000 },
): Promise<Page<PublicApiKey>> {
  const found = await pageOf<ApiKeyRow>(context, MODEL, {
    where: eq(owner),
    sortBy: { field: 'createdAt', direction: 'desc' },
    page,
  })
  return { ...found, items: found.items.map(toPublic) }
}

/**
 * When a new key stops working: `expiresIn` seconds from now, the default when it is
 * left out, or never when `null` is allowed.
 * @throws AuthwardError API_KEY_EXPIRY_NOT_ALLOWED
 */
export function expiryFor(
  context: AuthContext,
  settings: ResolvedApiKey,
  expiresIn: number | null | undefined,
): Date | null {
  if (expiresIn === null) {
    if (!settings.allowNoExpiry) throw apiKeyError('API_KEY_EXPIRY_NOT_ALLOWED')
    return null
  }
  const seconds = expiresIn ?? settings.defaultExpiresIn
  if (seconds > settings.maxExpiresIn) throw apiKeyError('API_KEY_EXPIRY_NOT_ALLOWED')
  return new Date(context.now().getTime() + seconds * 1000)
}

/** Facts a new key is made with. */
export interface KeyInput {
  /** The user it belongs to, or who makes it when it belongs to an organization. */
  readonly userId: string | null
  readonly organizationId: string | null
  readonly name: string
  readonly permissions: ApiKeyPermissions
  readonly expiresAt: Date | null
  readonly rateLimit: ResolvedApiKey['rateLimit']
}

/**
 * Stores a new key and returns it. The key is shown this once.
 * @throws AuthwardError API_KEY_LIMIT_REACHED
 */
export async function storeKey(
  ctx: EndpointContext,
  settings: ResolvedApiKey,
  input: KeyInput,
): Promise<{ key: string; apiKey: PublicApiKey }> {
  const { store } = ctx.context
  const { organizationId } = input
  const owner = organizationId ? { organizationId } : { userId: input.userId }
  const most = organizationId ? settings.maxKeysPerOrganization : settings.maxKeysPerUser
  const made = await newKey(settings)
  const row = await store.transaction(async (tx) => {
    // Touching the owner row serializes concurrent quota checks on databases with row locks.
    if (organizationId) await tx.updateMany('organization', eq({ id: organizationId }), {})
    else if (input.userId) await tx.updateMany('user', eq({ id: input.userId }), {})
    if ((await tx.count(MODEL, eq(owner))) >= most) throw apiKeyError('API_KEY_LIMIT_REACHED')
    return tx.create<ApiKeyRow>(MODEL, {
      userId: organizationId ? null : input.userId,
      organizationId,
      createdBy: input.userId,
      name: input.name,
      start: made.start,
      keyHash: made.keyHash,
      permissions: input.permissions,
      enabled: true,
      expiresAt: input.expiresAt,
      requestCount: 0,
      rateLimitWindow: input.rateLimit ? input.rateLimit.window : null,
      rateLimitMax: input.rateLimit ? input.rateLimit.max : null,
      windowCount: 0,
    })
  })
  if (!row) throw apiKeyError('API_KEY_NOT_FOUND')
  return { key: made.key, apiKey: toPublic(row) }
}

/** Turns a user's keys off when a directory deactivates them. They can't turn them on again. */
export async function disableKeysForUser(context: AuthContext, userId: string): Promise<void> {
  const mine = { field: 'userId', value: userId }
  const off = { enabled: false, disabledBy: 'directory' }
  await context.store.updateMany(MODEL, [mine, { field: 'enabled', value: true }], off)
  await context.store.updateMany(MODEL, [mine, { field: 'disabledBy', value: 'owner' }], off)
}

/** Lets a user turn their own keys on again once the directory turned the user on again. */
export async function unlockKeysForUser(context: AuthContext, userId: string): Promise<void> {
  const locked = [
    { field: 'userId', value: userId },
    { field: 'disabledBy', value: 'directory' },
  ]
  await context.store.updateMany(MODEL, locked, { disabledBy: 'owner' })
}

/** Any key by its id, for operators. */
export async function findKeyById(context: AuthContext, id: string): Promise<ApiKeyRow> {
  const row = await context.store.findOne<ApiKeyRow>(MODEL, [{ field: 'id', value: id }])
  if (!row) throw apiKeyError('API_KEY_NOT_FOUND')
  return row
}

/** Turns a key off so that only an operator can turn it on again. */
export async function lockKey(context: AuthContext, id: string): Promise<ApiKeyRow> {
  const change = { enabled: false, disabledBy: 'operator', previousKeyHash: null }
  const row = await context.store.update<ApiKeyRow>(MODEL, [{ field: 'id', value: id }], change)
  if (!row) throw apiKeyError('API_KEY_NOT_FOUND')
  return row
}
