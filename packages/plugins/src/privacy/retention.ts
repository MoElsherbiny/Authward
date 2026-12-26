import {
  type AuthContext,
  emitEvent,
  purgeExpired,
  SCHEDULED_DELETE,
  type Where,
} from '@authward/core'
import { rowsById } from '../shared/pages'
import { activeSince, markActive, type TrackedUser } from './activity'
import { type EraseContext, eraseUserData, isAnonymized } from './erase'
import { deletionPending } from './models'
import type { ResolvedPrivacy, RetentionResult } from './types'

const DAY = 86_400_000
const MAX_RUNS = 100

interface Lists {
  readonly inactiveUsers: string[]
  readonly noticedUsers: string[]
  readonly failedUsers: string[]
}

/** Warns a user once. A notice that can't be sent doesn't count, so the next run tries again. */
async function warn(
  ctx: EraseContext,
  settings: ResolvedPrivacy,
  user: TrackedUser,
): Promise<boolean> {
  const { store, now, logger } = ctx.context
  const deleteAt = new Date(now().getTime() + settings.inactiveNoticeDays * DAY)
  const mine = [{ field: 'id', value: user.id }]
  // Only one of two runs at the same moment changes the row, so the user gets one email.
  const claimed = await store.updateMany(
    'user',
    [...mine, { field: 'inactiveNoticeAt', value: null }],
    { inactiveNoticeAt: now() },
  )
  if (claimed === 0) return false
  try {
    await settings.sendInactiveNotice?.({ user, deleteAt })
  } catch (error) {
    await store.updateMany('user', mine, { inactiveNoticeAt: null })
    logger.error(
      'privacy: an inactivity notice could not be sent. The next run tries again.',
      error,
    )
    return false
  }
  const detail = { deleteAt: deleteAt.toISOString() }
  await emitEvent(ctx, { type: 'user.inactivity-noticed', userId: user.id, detail })
  return true
}

/** Warns or removes one user who looks idle, or notes that they are not. */
async function settle(
  ctx: EraseContext,
  settings: ResolvedPrivacy,
  user: TrackedUser,
  cutoff: Date,
  dryRun: boolean,
  lists: Lists,
): Promise<void> {
  const { context } = ctx
  if (isAnonymized(user) || (await deletionPending(context, user.id))) return
  if (await activeSince(context, user.id, cutoff)) {
    if (!dryRun) await markActive(context, user.id)
    return
  }
  const noticedAt = user.inactiveNoticeAt ? new Date(user.inactiveNoticeAt).getTime() : null
  if (noticedAt === null) {
    if (dryRun || (await warn(ctx, settings, user))) lists.noticedUsers.push(user.id)
    return
  }
  if (noticedAt > context.now().getTime() - settings.inactiveNoticeDays * DAY) return
  // Read again: they may have signed in since this batch was read.
  const current = await context.store.count('user', [
    { field: 'id', value: user.id },
    { field: 'lastActiveAt', value: cutoff, operator: 'lt' },
  ])
  if (current === 0) return
  if (!dryRun) await eraseUserData(ctx, settings, user, 'delete', { reason: 'inactive' })
  lists.inactiveUsers.push(user.id)
}

async function inactiveUsers(
  ctx: EraseContext,
  settings: ResolvedPrivacy,
  dryRun: boolean,
): Promise<Lists> {
  const { context } = ctx
  const lists: Lists = { inactiveUsers: [], noticedUsers: [], failedUsers: [] }
  const now = context.now()
  // Users from before the plugin count from the first run.
  if (!dryRun)
    await context.store.updateMany('user', [{ field: 'lastActiveAt', value: null }], {
      lastActiveAt: now,
    })
  if (settings.inactiveUserDays === null) return lists
  const cutoff = new Date(now.getTime() - settings.inactiveUserDays * DAY)
  const idle: Where[] = [{ field: 'lastActiveAt', value: cutoff, operator: 'lt' }]
  for await (const users of rowsById<TrackedUser>(context.store, 'user', idle, 100)) {
    for (const user of users) {
      try {
        await settle(ctx, settings, user, cutoff, dryRun, lists)
      } catch (error) {
        lists.failedUsers.push(user.id)
        context.logger.error('privacy: an inactive account could not be removed.', error)
      }
    }
  }
  return lists
}

/** What is past its time now, by the same rules the clean-up follows. */
async function countExpired(context: AuthContext) {
  const { store } = context
  const expired: Where[] = [{ field: 'expiresAt', value: context.now(), operator: 'lt' }]
  const scheduled = await store.count('verification', [
    ...expired,
    { field: 'identifier', operator: 'starts_with', value: `${SCHEDULED_DELETE}:` },
  ])
  return {
    expiredSessions: await store.count('session', expired),
    expiredVerifications: (await store.count('verification', expired)) - scheduled,
    scheduledDeletions: scheduled,
  }
}

/**
 * Deletes what is past its time: everything `auth.api.purgeExpired()` does, which includes
 * accounts whose deletion grace period is over, and, with `inactiveUserDays`, accounts nobody
 * has used for that long, after a notice. Run it daily from a scheduled job. With `dryRun` it
 * changes nothing and lists who it would warn and remove.
 */
export async function runRetention(
  ctx: EraseContext,
  settings: ResolvedPrivacy,
  dryRun: boolean,
): Promise<RetentionResult> {
  const expired = await countExpired(ctx.context)
  if (dryRun)
    return { dryRun, ...expired, ...(await inactiveUsers(ctx, settings, true)), more: false }
  let deletedUsers = 0
  let expiredVerifications = 0
  let more = true
  for (let run = 0; more && run < MAX_RUNS; run++) {
    const result = await purgeExpired(ctx)
    deletedUsers += result.deletedUsers
    expiredVerifications += result.deletedTokens
    more = result.more
  }
  return {
    dryRun,
    expiredSessions: expired.expiredSessions,
    expiredVerifications,
    scheduledDeletions: deletedUsers,
    ...(await inactiveUsers(ctx, settings, false)),
    more,
  }
}
