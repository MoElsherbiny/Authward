import type { ClientResult } from '@authward/client'
import { sessionChanged, type UiClient } from './client'
import type { Outcome } from './flow'

/** A second step the person owes before they are signed in. */
export interface TwoFactorData {
  /** Every method the person can pass the challenge with. */
  readonly methods: readonly string[]
  /** The method to start with, or the one in use. */
  readonly method: string
}

/** Methods this package has wording for. Anything else, such as from an address, is dropped. */
const KNOWN = new Set(['totp', 'email-otp', 'sms', 'passkey', 'backup-code'])

/** Reads a challenge from an answer or an address. Returns `null` when it isn't one. */
export function challengeFrom(challenge: unknown, methods: unknown): TwoFactorData | null {
  if (typeof challenge !== 'string' || !KNOWN.has(challenge)) return null
  const others = Array.isArray(methods) ? methods : ['backup-code']
  const all = [challenge, ...others.filter((method) => KNOWN.has(method))]
  return { method: challenge, methods: [...new Set(all)] as string[] }
}

/**
 * Where a sign-in goes after the server accepted the first step: on to the second one, or
 * done. Every sign-in flow ends here, so none can mistake a challenge for a session.
 */
export async function afterSignIn<F extends string>(
  client: UiClient,
  result: ClientResult<unknown>,
  clear: readonly F[] = [],
): Promise<Outcome<F, 'two-factor' | 'done', TwoFactorData>> {
  if (result.error) return { error: result.error }
  const answer = (result.data ?? {}) as { challenge?: unknown; methods?: unknown }
  if (typeof answer.challenge === 'string') {
    const data = challengeFrom(answer.challenge, answer.methods)
    if (!data) return { error: { status: 0, code: 'FEATURE_DISABLED', message: '' } }
    return { step: 'two-factor', status: 'idle', data, clear }
  }
  await sessionChanged(client)
  return { step: 'done', clear }
}
