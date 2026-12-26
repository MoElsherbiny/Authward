import { keyedHash } from '../crypto/sealed'
import { isAuthwardError } from '../domain/errors'
import type { AuthContext } from '../services/context'

/**
 * Claims a one-time key, such as a used TOTP step or backup code, so it works only once
 * even when two requests race. The claim is a `verification` row whose unique keyed hash
 * only one insert can win; reading first and writing later would let both requests pass.
 * @param ttl seconds the claim is kept; an expired claim can be made again
 * @returns true for the one caller that made the claim
 */
export async function claimOnce(
  context: AuthContext,
  purpose: string,
  key: string,
  ttl: number,
): Promise<boolean> {
  const valueHash = await keyedHash(context, `claim:${purpose}`, key)
  const row = {
    identifier: `claim:${purpose}`,
    valueHash,
    expiresAt: new Date(context.now().getTime() + ttl * 1000),
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await context.store.create('verification', row)
      return true
    } catch (error) {
      if (!(isAuthwardError(error) && error.code === 'CONFLICT')) throw error
    }
    const where = [{ field: 'valueHash', value: valueHash }]
    const existing = await context.store.findOne<{ id: string; expiresAt: Date }>(
      'verification',
      where,
    )
    if (existing && existing.expiresAt.getTime() > context.now().getTime()) return false
    if (existing)
      await context.store.deleteMany('verification', [{ field: 'id', value: existing.id }])
  }
  return false
}
