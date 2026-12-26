import { type AuthContext, type DataStore, keyedHash } from '@authward/core'
import { fromBase32, toBase32 } from './base32'
import { BACKUP_PURPOSE, normalise } from './codes'
import { sealSecret } from './service'

/** Where {@link importTwoFactor} writes. The user row must exist. */
export interface ImportTwoFactorTarget {
  readonly context: AuthContext
  readonly store: DataStore
  readonly userId: string
}

/**
 * Stores a second factor from another system, so a user keeps their authenticator app. Pass it to
 * `importUsers` of `@authward/migrate`. The secret must be the base32 text the app was set up
 * with, for 6-digit codes that change every 30 seconds.
 * @returns false when the secret can't be read or is too short to be safe
 */
export async function importTwoFactor(
  { context, store, userId }: ImportTwoFactorTarget,
  data: { readonly secret: string; readonly backupCodes?: readonly string[] | undefined },
): Promise<boolean> {
  const bytes = fromBase32(data.secret)
  if (!bytes || bytes.length < 10) return false
  await store.create('twoFactor', {
    userId,
    secret: await sealSecret(context, toBase32(bytes)),
    backupCodes: await Promise.all(
      (data.backupCodes ?? []).map((code) => keyedHash(context, BACKUP_PURPOSE, normalise(code))),
    ),
    methods: ['totp'],
    totpConfirmedAt: context.now(),
    lastTotpStep: null,
  })
  await store.updateMany('user', [{ field: 'id', value: userId }], { twoFactorEnabled: true })
  return true
}
