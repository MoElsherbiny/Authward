import type { AuthContext, User } from '@authward/core'

/** The user row with the plugin's own fields. */
export interface TrackedUser extends User, Record<string, unknown> {
  readonly lastActiveAt?: Date | null
  readonly inactiveNoticeAt?: Date | null
}

/** Notes that a user is active now, which also takes back a notice they were sent. */
export async function markActive(context: AuthContext, userId: string | null): Promise<void> {
  if (userId)
    await context.store.updateMany('user', [{ field: 'id', value: userId }], {
      lastActiveAt: context.now(),
      inactiveNoticeAt: null,
    })
}

/**
 * Whether a user was active since `cutoff` without a new sign-in: through a session that still
 * lives, wherever sessions are kept, or through a credential such as an API key or passkey
 * whose table says when it was last used.
 */
export async function activeSince(
  context: AuthContext,
  userId: string,
  cutoff: Date,
): Promise<boolean> {
  if ((await context.sessions.listForUser(userId)).length > 0) return true
  for (const [model, { fields }] of Object.entries(context.schema)) {
    if (fields.lastUsedAt?.type !== 'date' || fields.userId?.references?.model !== 'user') continue
    const used = await context.store.count(model, [
      { field: 'userId', value: userId },
      { field: 'lastUsedAt', operator: 'gte', value: cutoff },
    ])
    if (used > 0) return true
  }
  return false
}
