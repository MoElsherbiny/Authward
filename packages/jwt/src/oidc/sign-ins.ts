import {
  type AuthContext,
  isAuthwardError,
  type SignInGate,
  type SignInSuccess,
  steppedUpWithin,
} from '@authward/core'
import type { SignInRow } from './rows'
import { SIGN_INS } from './schema'

/** The `acr` values the provider gives out: one check, or a second factor too. */
export const ACR = {
  single: 'urn:authward:acr:single',
  multi: 'urn:authward:acr:mfa',
} as const

/** Sign-in methods with a registered name in RFC 8176. Others get no `amr` of their own. */
const AMR: Readonly<Record<string, string>> = {
  'email-password': 'pwd',
  'phone-number-password': 'pwd',
  passkey: 'pop',
  totp: 'otp',
  'email-otp': 'otp',
  'phone-number': 'sms',
  sms: 'sms',
}
/** How long a second-factor check in the session still counts, in seconds. */
const STEP_UP_COUNTS = 3600

async function record(
  { session, method, challengePassed, facts }: SignInSuccess,
  context: AuthContext,
) {
  const names = [method, challengePassed].map((name) => (name ? AMR[name] : undefined))
  const { maxLifetime } = context.resolved.session
  try {
    await context.store.create(SIGN_INS, {
      sessionId: session.id,
      userId: session.userId,
      methods: [...new Set(names.filter((name) => name !== undefined))],
      multiFactor: challengePassed !== null || facts.multiFactor === true,
      expiresAt: new Date(session.createdAt.getTime() + maxLifetime * 1000),
    })
  } catch (error) {
    if (!(isAuthwardError(error) && error.code === 'CONFLICT')) throw error
  }
}

/** Notes how each session was signed in to, so tokens can say so. */
export const signInRecorder: SignInGate = {
  onSuccess: (success, ctx) => record(success, ctx.context),
}

/** The `acr` and `amr` claims of a session. Left out when nobody knows how it began. */
export async function signInClaims(
  context: AuthContext,
  sessionId: string,
): Promise<{ readonly acr?: string; readonly amr?: readonly string[] }> {
  const row = await context.store.findOne<SignInRow>(SIGN_INS, [
    { field: 'sessionId', value: sessionId },
  ])
  const multi =
    row?.multiFactor === true || (await steppedUpWithin({ context }, sessionId, STEP_UP_COUNTS))
  if (!row && !multi) return {}
  const amr = [...(row?.methods ?? []), ...(multi ? ['mfa'] : [])]
  return { acr: multi ? ACR.multi : ACR.single, ...(amr.length > 0 ? { amr } : {}) }
}
