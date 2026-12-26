import { AuthwardError } from '../domain/errors'
import type { Account, User } from '../domain/models'
import { emitEvent } from '../events/emit'
import type { UrlContext } from '../http/callback-url'
import { revokeGrants } from '../oauth/revoke'
import { cascadeDelete } from '../storage/cascade'
import type { DataStore } from '../storage/data-store'
import { revokeUserTokens } from '../verification/user-tokens'
import { erasePersonalRows } from './personal-rows'
import { SCHEDULED_DELETE } from './scheduled-delete'

/** Settings for {@link deleteUserData}. */
export interface DeleteUserSettings {
  /** Who deleted the user, when that is someone else, such as an admin. */
  readonly actorId?: string
  /** More work in the same transaction, before the user row goes. Throw to stop the deletion. */
  readonly within?: (store: DataStore) => Promise<void>
  /** Facts for the `user.deleted` event, such as the reason. Never secrets. */
  readonly detail?: Readonly<Record<string, unknown>>
}

/**
 * Deletes a user with every row that points at them, in plugin tables too, and pending links,
 * and asks linked providers to end their access. Plugins may refuse first, then `beforeDelete`
 * may throw to stop it; `afterDelete` runs once the rows are gone.
 * @throws AuthwardError FORBIDDEN when a `user.delete.before` database hook refuses
 */
export async function deleteUserData(
  ctx: UrlContext,
  user: User,
  settings: DeleteUserSettings = {},
): Promise<void> {
  const { context } = ctx
  const hooks = context.options.user?.deleteUser
  const row = user as User & Record<string, unknown>
  const { plugins } = context.resolved
  for (const { userDeletion } of plugins) await userDeletion?.check?.(row, context)
  await hooks?.beforeDelete?.(user, ctx.request)
  const accounts = await context.store.findMany<Account & Record<string, unknown>>('account', {
    where: [{ field: 'userId', value: user.id }],
  })
  await context.store.transaction(async (store) => {
    await settings.within?.(store)
    // Plugins go first: a foreign key may take the rows they read along with the user.
    for (const { userDeletion } of plugins) await userDeletion?.run?.(row, { store, context })
    // The user row goes next: a database hook may refuse it, and then nothing else changes.
    if (!(await store.delete('user', [{ field: 'id', value: user.id }])))
      throw new AuthwardError('FORBIDDEN', { message: 'A hook stopped the deletion.' })
    await cascadeDelete(store, context.schema, 'user', [user.id])
    await erasePersonalRows(store, context.schema, user)
    await revokeUserTokens(store, user.id, ['verify-email', SCHEDULED_DELETE])
  })
  await context.sessions.revokeForUser(user.id)
  await emitEvent(ctx, {
    type: 'user.deleted',
    userId: user.id,
    ...(settings.actorId ? { actorId: settings.actorId } : {}),
    ...(settings.detail ? { detail: settings.detail } : {}),
  })
  await revokeGrants(context, accounts)
  await hooks?.afterDelete?.(user, ctx.request)
}
