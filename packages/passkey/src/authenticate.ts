import {
  AuthwardError,
  completeSignIn,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  failPendingAttempt,
  finishChallenge,
  markSteppedUp,
  type PendingSignIn,
  readPendingSignIn,
  requireSession,
  reservePendingAttempt,
  type SessionData,
  type SignInChallenge,
  type SignInGate,
  type StandardSchemaV1,
} from '@authward/core'
import type { AuthenticationResponseJSON } from '@simplewebauthn/server'
import { z } from 'zod'
import { assertionOptions, checkAssertion, type PasskeyPrompt } from './assertion'
import { reportFailedPasskey } from './failed'
import { credentialJson } from './registration'
import type { AnyUser, ResolvedPasskey } from './types'

/** Body for the endpoints that check a passkey. */
export interface AssertionBody {
  readonly response: AuthenticationResponseJSON
}

const assertionBody: StandardSchemaV1<AssertionBody> = z.object({
  response: credentialJson<AuthenticationResponseJSON>(),
})

type Options = PasskeyPrompt
type Status = { status: boolean }

/** The endpoints that use a passkey. */
export type AuthenticateEndpoints = {
  readonly generatePasskeyAuthenticationOptions: Endpoint<
    '/passkey/generate-authenticate-options',
    'GET',
    undefined,
    undefined,
    Options
  >
  readonly signInPasskey: Endpoint<
    '/sign-in/passkey',
    'POST',
    typeof assertionBody,
    undefined,
    SessionData | SignInChallenge
  >
  readonly passkeyTwoFactorOptions: Endpoint<
    '/passkey/two-factor-options',
    'POST',
    undefined,
    undefined,
    Options
  >
  readonly verifyPasskeyTwoFactor: Endpoint<
    '/passkey/verify-two-factor',
    'POST',
    typeof assertionBody,
    undefined,
    SessionData
  >
  readonly passkeyStepUpOptions: Endpoint<
    '/passkey/step-up-options',
    'POST',
    undefined,
    undefined,
    Options
  >
  readonly verifyPasskeyStepUp: Endpoint<
    '/passkey/verify-step-up',
    'POST',
    typeof assertionBody,
    undefined,
    Status
  >
}

const findUser = (ctx: EndpointContext, id: string): Promise<AnyUser | null> =>
  ctx.context.store.findOne<AnyUser>('user', [{ field: 'id', value: id }])

/**
 * Refuses a passkey as the second factor when a passkey was the first. The second step only
 * comes up then because no PIN or biometric was checked (or a risk check challenged it), and
 * the same key proves no more.
 */
function refuseSameFactor(pending: PendingSignIn): void {
  if (pending.method === 'passkey') throw new AuthwardError('FEATURE_DISABLED')
}

/** Builds the endpoints that sign in, pass a challenge or step up with a passkey. */
export function authenticateEndpoints(settings: ResolvedPasskey): AuthenticateEndpoints {
  return {
    /** WebAuthn options for signing in with a passkey. */
    generatePasskeyAuthenticationOptions: createEndpoint(
      '/passkey/generate-authenticate-options',
      { method: 'GET' },
      (ctx): Promise<Options> => assertionOptions(ctx, settings, 'sign-in', null),
    ),
    /** Checks a passkey response and signs the user in. */
    signInPasskey: createEndpoint(
      '/sign-in/passkey',
      { method: 'POST', body: assertionBody },
      async (ctx): Promise<SessionData | SignInChallenge> => {
        const { row, userVerified } = await checkAssertion(
          ctx,
          settings,
          'sign-in',
          null,
          ctx.body.response,
        ).catch((error: unknown) => reportFailedPasskey(ctx, ctx.body.response.id, error))
        const user = await findUser(ctx, row.userId)
        if (!user) throw new AuthwardError('UNAUTHORIZED')
        return completeSignIn(ctx, user, 'passkey', { multiFactor: userVerified })
      },
    ),
    /** WebAuthn options to use a passkey as the second step of a sign-in. */
    passkeyTwoFactorOptions: createEndpoint(
      '/passkey/two-factor-options',
      { method: 'POST' },
      async (ctx): Promise<Options> => {
        const pending = await readPendingSignIn(ctx)
        refuseSameFactor(pending)
        return assertionOptions(ctx, settings, 'two-factor', pending.userId)
      },
    ),
    /** Checks a passkey response as the second step and finishes the sign-in. */
    verifyPasskeyTwoFactor: createEndpoint(
      '/passkey/verify-two-factor',
      { method: 'POST', body: assertionBody },
      async (ctx): Promise<SessionData> => {
        refuseSameFactor(await readPendingSignIn(ctx))
        const attempt = await reservePendingAttempt(ctx)
        try {
          await checkAssertion(
            ctx,
            settings,
            'two-factor',
            attempt.pending.userId,
            ctx.body.response,
          )
        } catch (error) {
          await failPendingAttempt(ctx, attempt)
          throw error
        }
        return finishChallenge(ctx, 'passkey')
      },
    ),
    /** WebAuthn options to confirm a sensitive action with a passkey. */
    passkeyStepUpOptions: createEndpoint(
      '/passkey/step-up-options',
      { method: 'POST', blockImpersonation: true },
      async (ctx): Promise<Options> => {
        const { user } = await requireSession(ctx)
        return assertionOptions(ctx, settings, 'step-up', user.id)
      },
    ),
    /**
     * Checks a passkey response for a sensitive action and marks the session as freshly verified.
     */
    verifyPasskeyStepUp: createEndpoint(
      '/passkey/verify-step-up',
      { method: 'POST', blockImpersonation: true, body: assertionBody },
      async (ctx): Promise<Status> => {
        const { user, session } = await requireSession(ctx)
        const { row } = await checkAssertion(ctx, settings, 'step-up', user.id, ctx.body.response)
        // A key added in this very session proves nothing about who started the session.
        if (row.createdAt.getTime() > session.createdAt.getTime())
          throw new AuthwardError('SESSION_NOT_FRESH')
        await markSteppedUp(ctx, session.id)
        return { status: true }
      },
    ),
  }
}

/** Offers a passkey as a second factor to users who have one. */
export const passkeyChallenge: SignInGate = {
  async challengeMethods(user, ctx, firstMethod) {
    if (firstMethod === 'passkey') return []
    const found = await ctx.context.store.findOne('passkey', [{ field: 'userId', value: user.id }])
    return found ? ['passkey'] : []
  },
}
