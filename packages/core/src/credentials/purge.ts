import type { Verification } from '../domain/models'
import type { UrlContext } from '../http/callback-url'
import { findUserById } from './accounts'
import { deleteUserData } from './delete-user'
import { SCHEDULED_DELETE } from './scheduled-delete'

const BATCH = 200
const MAX_BATCHES = 25

type VerificationRow = Verification & Record<string, unknown>

/** What one run of the clean-up job did. */
export interface PurgeResult {
  readonly deletedUsers: number
  readonly deletedTokens: number
  /** Expired rows deleted from other tables, such as sessions and rate-limit counters. */
  readonly deletedRows: number
  /** Accounts that could not be deleted, for example because `beforeDelete` threw. */
  readonly failedUsers: number
  /** True when expired tokens are left. Call it again. */
  readonly more: boolean
}

/** Removes one expired row, and the account it schedules for deletion, if any. */
async function purgeRow(ctx: UrlContext, row: VerificationRow): Promise<'user' | 'token'> {
  const prefix = `${SCHEDULED_DELETE}:`
  const user = row.identifier.startsWith(prefix)
    ? await findUserById(ctx.context.store, row.identifier.slice(prefix.length))
    : null
  if (user) await deleteUserData(ctx, user)
  await ctx.context.store.deleteMany('verification', [{ field: 'id', value: row.id }])
  return user ? 'user' : 'token'
}

/** Deletes expired rows from every table that says when its rows expire. */
async function purgeTables(ctx: UrlContext): Promise<number> {
  const { store, schema, now } = ctx.context
  let deleted = 0
  for (const [model, { expires, fields }] of Object.entries(schema)) {
    if (!expires) continue
    const value = fields[expires]?.type === 'number' ? now().getTime() : now()
    deleted += await store.deleteMany(model, [{ field: expires, operator: 'lt', value }])
  }
  return deleted
}

/**
 * Removes accounts whose grace period has ended, and deletes expired tokens, sessions,
 * counters and plugin rows. Run it on a schedule. It stops after 5,000 tokens, so call it
 * again while `more` is true. An account that can't be deleted is logged and skipped, and
 * tried again on the next run.
 */
export async function purgeExpired(ctx: UrlContext): Promise<PurgeResult> {
  const { store, logger } = ctx.context
  const deletedRows = await purgeTables(ctx)
  const failed: string[] = []
  let deletedUsers = 0
  let deletedTokens = 0
  let more = true
  for (let batch = 0; batch < MAX_BATCHES && more; batch++) {
    const rows = await store.findMany<VerificationRow>('verification', {
      where: [
        { field: 'expiresAt', value: ctx.context.now(), operator: 'lt' },
        ...(failed.length > 0 ? [{ field: 'id', value: failed, operator: 'not_in' as const }] : []),
      ],
      limit: BATCH,
    })
    for (const row of rows) {
      try {
        if ((await purgeRow(ctx, row)) === 'user') deletedUsers++
        else deletedTokens++
      } catch (error) {
        failed.push(row.id)
        logger.error('A scheduled account deletion failed. It will be tried again.', error)
      }
    }
    more = rows.length === BATCH
  }
  return { deletedUsers, deletedTokens, deletedRows, failedUsers: failed.length, more }
}
