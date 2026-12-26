import { type PurgeResult, purgeExpired } from '../../credentials/purge'
import { cancelDeletion, deletionDate } from '../../credentials/scheduled-delete'
import { createEndpoint, type Endpoint } from '../../http/endpoint'
import { requireSession } from '../../session/current-session'
import { requireFeature } from './guards'

/** What `deletionStatus` answers. */
export interface DeletionStatus {
  /** When the account will be removed, or `null` when it is not scheduled. */
  readonly deleteAt: Date | null
}

/**
 * `GET /delete-user/status`: when the signed-in user's account is due to be removed, so the app
 * can offer to cancel after they sign in again during the grace period.
 */
export const deletionStatus: Endpoint<
  '/delete-user/status',
  'GET',
  undefined,
  undefined,
  DeletionStatus
> = createEndpoint('/delete-user/status', { method: 'GET' }, async (ctx) => {
  requireFeature(ctx.context.resolved.deleteUserEnabled)
  const { user } = await requireSession(ctx)
  return { deleteAt: await deletionDate(ctx.context, user.id) }
})

/** What `cancelDeletion` answers. */
export interface CancelDeletionResult {
  /** Whether a removal was pending and is now cancelled. */
  readonly cancelled: boolean
}

/** `POST /delete-user/cancel`: keeps the signed-in user's account during the grace period. */
export const cancelUserDeletion: Endpoint<
  '/delete-user/cancel',
  'POST',
  undefined,
  undefined,
  CancelDeletionResult
> = createEndpoint(
  '/delete-user/cancel',
  { method: 'POST', blockImpersonation: true },
  async (ctx) => {
    requireFeature(ctx.context.resolved.deleteUserEnabled)
    const { user } = await requireSession(ctx)
    return { cancelled: await cancelDeletion(ctx, user.id) }
  },
)

/**
 * `auth.api.purgeExpired()`: removes accounts past their grace period and deletes expired
 * single-use tokens. Server only: run it from a scheduled job.
 */
export const purgeExpiredData: Endpoint<
  '/maintenance/purge-expired',
  'POST',
  undefined,
  undefined,
  PurgeResult,
  true
> = createEndpoint('/maintenance/purge-expired', { method: 'POST', serverOnly: true }, (ctx) =>
  purgeExpired(ctx),
)
