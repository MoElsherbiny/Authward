import { type AuthContext, hashToken, type User } from '@authward/core'
import { isBanned } from '../admin/ban'
import { findMember } from '../organization/service'
import { isDeprovisioned } from '../scim/access'
import { MODEL, toPublic } from './service'
import { covers, intersectPermissions } from './settings'
import type {
  ApiKeyPermissions,
  ApiKeyRow,
  ApiKeyVerification,
  PublicApiKey,
  ResolvedApiKey,
} from './types'

const MAX_KEY_LENGTH = 64
/** How often a key without a limit notes that it was used, in milliseconds. */
const NOTE_EVERY_MS = 60_000
/** Rounds to find a window that holds still. Each one means another request moved it. */
const MAX_ROUNDS = 10

type UserRow = User & Record<string, unknown>

const looksLikeKey = (settings: ResolvedApiKey, key: string): boolean =>
  key.length <= MAX_KEY_LENGTH && key.startsWith(settings.prefix)

/** The key's row, by its secret or by the one it replaced while that still works. */
async function findKey(context: AuthContext, key: string): Promise<ApiKeyRow | null> {
  const hash = await hashToken(key)
  const { store } = context
  const row = await store.findOne<ApiKeyRow>(MODEL, [{ field: 'keyHash', value: hash }])
  if (row) return row
  return store.findOne<ApiKeyRow>(MODEL, [
    { field: 'previousKeyHash', value: hash },
    { field: 'previousExpiresAt', value: context.now(), operator: 'gt' },
  ])
}

/** The user behind a key. `undefined` means the key must not work: they are gone or turned off. */
async function ownerOf(context: AuthContext, row: ApiKeyRow): Promise<UserRow | null | undefined> {
  if (row.organizationId) return null
  const user = await context.store.findOne<UserRow>('user', [{ field: 'id', value: row.userId }])
  if (!user || isBanned(user, context.now().getTime())) return undefined
  return (await isDeprovisioned(context, user)) ? undefined : user
}

/** What a key may do now: its own permissions, within what `authorize` says its owner may do. */
async function permissionsNow(
  context: AuthContext,
  settings: ResolvedApiKey,
  key: PublicApiKey,
  user: UserRow | null,
): Promise<ApiKeyPermissions | null> {
  if (!settings.authorize) return key.permissions
  const allowed = await settings.authorize({
    key,
    user,
    roleIn: async (organizationId) =>
      user ? ((await findMember(context, organizationId, user.id))?.role ?? null) : null,
  })
  return allowed && intersectPermissions(key.permissions, allowed)
}

/** A key without a limit is never refused, so its use is only noted, now and then. */
async function noteUse(context: AuthContext, row: ApiKeyRow): Promise<void> {
  const now = context.now()
  const mine = [{ field: 'id', value: row.id }]
  const recent = row.lastUsedAt && now.getTime() - row.lastUsedAt.getTime() < NOTE_EVERY_MS
  await context.store.increment(MODEL, mine, 'requestCount', 1, recent ? {} : { lastUsedAt: now })
}

/**
 * Counts one use in the key's current window, or starts a new window. The database does the
 * counting, so parallel requests are each counted once and none is refused while uses are left.
 * @returns seconds to wait when the key is over its limit, or `null`
 */
async function countUse(context: AuthContext, first: ApiKeyRow): Promise<number | null> {
  const { store } = context
  const mine = { field: 'id', value: first.id }
  let row: ApiKeyRow | null = first
  for (let round = 0; round < MAX_ROUNDS && row; round++) {
    const now = context.now()
    const length = Number(row.rateLimitWindow) * 1000
    const max = Number(row.rateLimitMax)
    const left = (row.windowStart?.getTime() ?? 0) + length - now.getTime()
    const sameWindow = [mine, { field: 'windowStart', value: row.windowStart ?? null }]
    if (left > 0) {
      const room = { field: 'windowCount', value: max, operator: 'lt' } as const
      if ((await store.increment(MODEL, [...sameWindow, room], 'windowCount', 1)) > 0) return null
    } else if (
      (await store.updateMany(MODEL, sameWindow, { windowStart: now, windowCount: 1 })) > 0
    )
      return null
    const seen: Date | null = row.windowStart
    row = await store.findOne<ApiKeyRow>(MODEL, [mine])
    const moved = row?.windowStart?.getTime() !== seen?.getTime()
    if (left > 0 && !moved) return Math.max(1, Math.ceil(left / 1000))
  }
  return 1
}

const hasLimit = (row: ApiKeyRow): boolean =>
  row.rateLimitWindow !== null && row.rateLimitMax !== null

/**
 * Checks a key: it must exist, be enabled and unexpired, belong to an organization or to a
 * user who may still sign in, hold every permission asked for, and be within its rate limit.
 * Each valid use counts against the limit.
 */
export async function verifyKey(
  context: AuthContext,
  settings: ResolvedApiKey,
  key: string,
  permissions: ApiKeyPermissions | undefined,
): Promise<ApiKeyVerification> {
  if (!looksLikeKey(settings, key)) return { valid: false, error: 'INVALID_API_KEY' }
  const row = await findKey(context, key)
  const owner = row ? await ownerOf(context, row) : undefined
  if (!row || owner === undefined) return { valid: false, error: 'INVALID_API_KEY' }
  if (!row.enabled) return { valid: false, error: 'API_KEY_DISABLED' }
  if (row.expiresAt && row.expiresAt.getTime() <= context.now().getTime())
    return { valid: false, error: 'API_KEY_EXPIRED' }
  const shown = toPublic(row)
  const held = await permissionsNow(context, settings, shown, owner)
  if (!held || (permissions && !covers(held, permissions)))
    return { valid: false, error: 'API_KEY_FORBIDDEN' }
  const retryAfter = hasLimit(row) ? await countUse(context, row) : null
  if (retryAfter !== null) return { valid: false, error: 'API_KEY_RATE_LIMITED', retryAfter }
  await noteUse(context, row)
  return { valid: true, key: { ...shown, permissions: held } }
}
