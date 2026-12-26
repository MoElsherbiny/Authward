import type { User } from '../domain/models'
import { emitEvent } from '../events/emit'
import type { EndpointContext } from '../http/endpoint'
import { revokeUserTokens } from '../verification/user-tokens'

type UserRow = User & Record<string, unknown>

/**
 * Removes every way into an account: the password, linked providers, plugin credentials such as
 * passkeys and API keys, links that still work, and every session.
 * @param update user fields to write in the same transaction
 * @param reason why, for the `user.credentials-removed` event
 * @returns the user as stored now
 */
export async function removeCredentials(
  ctx: Pick<EndpointContext, 'context'> & Partial<Pick<EndpointContext, 'headers' | 'request'>>,
  user: UserRow,
  reason: string,
  update: Readonly<Record<string, unknown>> = {},
): Promise<UserRow> {
  const { store, sessions, resolved } = ctx.context
  const byUser = [{ field: 'userId', value: user.id }]
  const fields: Record<string, unknown> = {}
  const updated = await store.transaction(async (tx) => {
    let removed = await tx.deleteMany('account', byUser)
    for (const { credentials } of resolved.plugins) {
      Object.assign(fields, credentials?.userFields)
      for (const model of credentials?.models ?? []) removed += await tx.deleteMany(model, byUser)
    }
    await revokeUserTokens(tx, user.id, ['verify-email', 'scheduled-delete'])
    Object.assign(fields, update)
    const where = [{ field: 'id', value: user.id }]
    const row =
      Object.keys(fields).length > 0 ? await tx.update<UserRow>('user', where, fields) : null
    return { row, removed }
  })
  const ended = await sessions.revokeForUser(user.id)
  if (updated.removed > 0 || ended > 0)
    await emitEvent(ctx, {
      type: 'user.credentials-removed',
      userId: user.id,
      detail: { reason, credentials: updated.removed, sessions: ended },
    })
  return updated.row ?? { ...user, ...fields }
}

/**
 * Hands an unverified account to the person who just proved they own its email. Anyone can
 * sign up with someone else's address, so whatever was added before the proof is removed:
 * the password, linked providers, plugin credentials such as passkeys, and every session.
 * @returns the user, now verified
 */
export async function claimUnverifiedUser(ctx: EndpointContext, user: UserRow): Promise<UserRow> {
  const owned = await removeCredentials(ctx, user, 'email-proven', { emailVerified: true })
  await emitEvent(ctx, { type: 'email.verified', userId: user.id })
  return owned
}
