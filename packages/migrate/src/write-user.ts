import type { AuthContext, DataStore } from '@authward/core'
import type { PlannedUser } from './checks'
import type { ImportOptions } from './types'

const NAME_LIMIT = 256

async function createAccounts(
  store: DataStore,
  userId: string,
  planned: PlannedUser,
  includePassword: boolean,
) {
  const rows = [
    ...(includePassword && planned.hash
      ? [{ providerId: 'credential', accountId: userId, passwordHash: planned.hash }]
      : []),
    ...(planned.source.accounts ?? []).map(({ providerId, accountId }) => ({
      providerId,
      accountId,
      passwordHash: null,
    })),
  ]
  for (const row of rows) await store.create('account', { ...row, userId, passwordHistory: null })
}

/**
 * Writes a user with their accounts and second factor, all of it or none.
 * @returns whether the second factor, if there was one, could be used
 */
export function writeUser(
  context: AuthContext,
  planned: PlannedUser,
  options: ImportOptions,
): Promise<boolean> {
  const { source, email, values, twoFactor } = planned
  return context.store.transaction(async (store) => {
    const created = await store.create<{ id: string }>('user', {
      ...(source.id ? { id: source.id } : {}),
      email,
      name: source.name.slice(0, NAME_LIMIT),
      emailVerified: source.email ? source.emailVerified : false,
      image: source.image ?? null,
      ...(source.createdAt ? { createdAt: source.createdAt } : {}),
      ...values,
    })
    if (!created) throw new Error('A create hook refused the user.')
    const keptFactor =
      twoFactor?.totpSecret && options.importTwoFactor
        ? await options.importTwoFactor(
            { context, store, userId: created.id },
            { secret: twoFactor.totpSecret, backupCodes: twoFactor.backupCodes },
          )
        : true
    await createAccounts(
      store,
      created.id,
      planned,
      keptFactor || options.allowTwoFactorDowngrade === true,
    )
    return keptFactor
  })
}
