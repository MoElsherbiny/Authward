import { bytesToBase64Url } from '../crypto/encoding'
import { randomBytes } from '../crypto/random'
import type { User, Verification } from '../domain/models'
import { emitEvent } from '../events/emit'
import type { UrlContext } from '../http/callback-url'
import type { AuthContext } from '../services/context'
import { hashToken } from '../session/token'

/** Verification rows marking an account for removal start with this. */
export const SCHEDULED_DELETE = 'scheduled-delete'

type VerificationRow = Verification & Record<string, unknown>

const markerFor = (userId: string): string => `${SCHEDULED_DELETE}:${userId}`

/** When the user's account is due to be removed, or `null` when it is not scheduled. */
export async function deletionDate(context: AuthContext, userId: string): Promise<Date | null> {
  const row = await context.store.findOne<VerificationRow>('verification', [
    { field: 'identifier', value: markerFor(userId) },
  ])
  return row?.expiresAt ?? null
}

/**
 * Schedules the user's account for removal after the grace period and signs it out everywhere.
 * Asking again keeps the first date, so a repeat cannot push removal back.
 */
export async function scheduleDeletion(ctx: UrlContext, user: User): Promise<Date> {
  const { context } = ctx
  const existing = await deletionDate(context, user.id)
  const deleteAt =
    existing ?? new Date(context.now().getTime() + context.resolved.deleteGracePeriod * 1000)
  if (!existing)
    await context.store.create('verification', {
      identifier: markerFor(user.id),
      // A random hash fills the unique column; nothing can redeem it.
      valueHash: await hashToken(bytesToBase64Url(randomBytes(32))),
      expiresAt: deleteAt,
    })
  await context.sessions.revokeForUser(user.id)
  await emitEvent(ctx, {
    type: 'user.deletion-scheduled',
    userId: user.id,
    detail: { deleteAt: deleteAt.toISOString() },
  })
  return deleteAt
}

/** Cancels a scheduled removal. @returns whether one was pending */
export async function cancelDeletion(ctx: UrlContext, userId: string): Promise<boolean> {
  const removed = await ctx.context.store.deleteMany('verification', [
    { field: 'identifier', value: markerFor(userId) },
  ])
  if (removed > 0) await emitEvent(ctx, { type: 'user.deletion-cancelled', userId })
  return removed > 0
}
