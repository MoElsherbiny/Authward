import { type EndpointContext, emitEvent, hashToken, isAuthwardError } from '@authward/core'
import type { PasskeyRow } from './types'

/**
 * Reports a refused passkey sign-in as `sign-in.failed`, as a wrong password is, then rethrows.
 * A prompt that only waited too long is not a failure.
 */
export async function reportFailedPasskey(
  ctx: EndpointContext,
  credentialId: string,
  error: unknown,
): Promise<never> {
  if (isAuthwardError(error) && error.code !== 'PASSKEY_CHALLENGE_EXPIRED') {
    const row = await ctx.context.store.findOne<PasskeyRow>('passkey', [
      { field: 'credentialIdHash', value: await hashToken(credentialId) },
    ])
    const detail = { method: 'passkey', reason: error.code }
    await emitEvent(ctx, { type: 'sign-in.failed', userId: row?.userId ?? null, detail })
  }
  throw error
}
