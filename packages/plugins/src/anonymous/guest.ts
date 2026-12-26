import {
  type AuthContext,
  deleteUserData,
  emitEvent,
  type HookContext,
  type User,
} from '@authward/core'

/** A user row with the fields plugins add. */
export type UserRow = User & Record<string, unknown>

/** Events that can mean a guest just gained a way to sign in again. */
export const UPGRADE_EVENTS: ReadonlySet<string> = new Set([
  'account.linked',
  'email.verified',
  'passkey.added',
  'phone-number.verified',
])

/** Whether the user could get back into this account: a proven address or stored credentials. */
async function hasWayIn(context: AuthContext, user: UserRow): Promise<boolean> {
  if (user.emailVerified || user.phoneNumberVerified === true) return true
  const models = context.resolved.plugins.flatMap((plugin) => plugin.credentials?.models ?? [])
  for (const model of ['account', ...models])
    if (await context.store.findOne(model, [{ field: 'userId', value: user.id }])) return true
  return false
}

/**
 * Tells whether a user is still a guest, from the database. A user who gained a way in is not:
 * the mark is taken off and `user.upgraded` is emitted. Everything that treats guests
 * differently asks here, so a lost event can't leave a real account marked as a guest.
 * @returns the guest, or null for anyone else
 */
export async function guestOrUpgrade(
  ctx: Pick<HookContext, 'context'>,
  userId: string,
): Promise<UserRow | null> {
  const { context } = ctx
  const byId = [{ field: 'id', value: userId }]
  const user = await context.store.findOne<UserRow>('user', byId)
  if (user?.isAnonymous !== true) return null
  if (!(await hasWayIn(context, user))) return user
  const mine = [...byId, { field: 'isAnonymous', value: true }]
  if ((await context.store.updateMany('user', mine, { isAnonymous: false })) > 0)
    await emitEvent(ctx, { type: 'user.upgraded', userId })
  return null
}

/** Deletes a guest the way any account is deleted, with its data, hooks and event. */
export const deleteGuest = (
  ctx: Pick<HookContext, 'context' | 'request'>,
  guest: UserRow,
): Promise<void> => deleteUserData(ctx, guest)
