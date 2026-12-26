import type { AuthContext } from '@authward/core'
import { rowsById } from './pages'

const CHALLENGE_PREFIX = 'sign-in-challenge:'

/**
 * Deletes every pending `sign-in-challenge:*` verification row for a user, so a user
 * who is banned, SCIM-deactivated, or has their password reset mid-challenge cannot finish it.
 */
export async function clearPendingChallenges(context: AuthContext, userId: string): Promise<void> {
  const where = [
    { field: 'identifier', operator: 'starts_with' as const, value: CHALLENGE_PREFIX },
    { field: 'identifier', operator: 'ends_with' as const, value: `:${userId}` },
  ]
  for await (const rows of rowsById<{ id: string; identifier: string }>(
    context.store,
    'verification',
    where,
    100,
  )) {
    const ids = rows
      .filter((row) => {
        const rest = row.identifier.slice(CHALLENGE_PREFIX.length).split(':').slice(2).join(':')
        return rest === userId
      })
      .map((row) => row.id)
    if (ids.length > 0)
      await context.store.deleteMany('verification', [{ field: 'id', operator: 'in', value: ids }])
  }
}
