import type { AuthContext, SignInGate } from '@authward/core'
import type { UserRow } from './service'

export { clearPendingChallenges } from '../shared/challenges'

/** Whether the user is banned now. A ban whose end date has passed no longer counts. */
export function isBanned(user: UserRow, now: number): boolean {
  if (user.banned !== true) return false
  const ends = user.banExpires instanceof Date ? user.banExpires : null
  return ends === null || ends.getTime() > now
}

/** Clears a ban whose end date has passed, so the record matches what the user sees. */
async function liftExpired(context: AuthContext, user: UserRow): Promise<void> {
  if (user.banned !== true || isBanned(user, context.now().getTime())) return
  await context.store.update('user', [{ field: 'id', value: user.id }], {
    banned: false,
    banReason: null,
    banExpires: null,
  })
}

/**
 * Stops banned users at every sign-in method: password, social, passkey, magic link, codes
 * and verification links all pass through the sign-in gate. Their sessions end when the ban
 * starts.
 */
export const banGate: SignInGate = {
  async assess(attempt, ctx) {
    if (isBanned(attempt.user, ctx.context.now().getTime()))
      return { action: 'block', reason: 'banned' }
    await liftExpired(ctx.context, attempt.user)
    return undefined
  },
  mayHoldSession: (user, { context }) => !isBanned(user, context.now().getTime()),
}
