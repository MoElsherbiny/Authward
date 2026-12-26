import type { EndpointContext } from '@authward/core'
import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  type PublicKeyCredentialRequestOptionsJSON,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server'
import { newChallenge, takeChallenge } from './challenge'
import { passkeyError } from './errors'
import {
  passkeyByCredential,
  relyingParty,
  requiresVerification,
  toCredential,
  userPasskeys,
} from './service'
import type { ChallengePurpose, PasskeyRow, ResolvedPasskey } from './types'

/** Prompt options, and how long their challenge works, so a page can ask again in time. */
export type PasskeyPrompt = PublicKeyCredentialRequestOptionsJSON & {
  /** Seconds until the server stops accepting an answer. */
  readonly challengeExpiresIn: number
}

/** A step-up proves who is there, so it always needs the PIN, face or fingerprint. */
const needsVerification = (settings: ResolvedPasskey, purpose: ChallengePurpose): boolean =>
  purpose === 'step-up' || requiresVerification(settings)

/**
 * Prompt options for using a passkey. With a user, only their passkeys are offered; without
 * one, the browser offers any passkey for this site, which is what autofill needs.
 */
export async function assertionOptions(
  ctx: EndpointContext,
  settings: ResolvedPasskey,
  purpose: ChallengePurpose,
  userId: string | null,
): Promise<PasskeyPrompt> {
  const rows = userId ? await userPasskeys(ctx, userId) : []
  if (userId && rows.length === 0) throw passkeyError('PASSKEY_NOT_FOUND')
  const options = await generateAuthenticationOptions({
    rpID: relyingParty(ctx, settings).id,
    challenge: await newChallenge(ctx, settings, purpose, userId),
    timeout: settings.timeout,
    userVerification: needsVerification(settings, purpose)
      ? 'required'
      : (settings.authenticatorSelection.userVerification ?? 'preferred'),
    allowCredentials: rows.map((row) => toCredential(row)),
  })
  return { ...options, challengeExpiresIn: settings.challengeExpiresIn }
}

/** A passkey that just proved itself. */
export interface CheckedPasskey {
  readonly row: PasskeyRow
  /** The authenticator checked a PIN, face or fingerprint, so this was two factors. */
  readonly userVerified: boolean
}

/**
 * Checks a passkey response against this browser's challenge, the stored public key and the
 * signature counter, then records the new counter if no other use changed it first.
 * @throws PASSKEY_CHALLENGE_EXPIRED, PASSKEY_NOT_FOUND or PASSKEY_VERIFICATION_FAILED
 */
export async function checkAssertion(
  ctx: EndpointContext,
  settings: ResolvedPasskey,
  purpose: ChallengePurpose,
  userId: string | null,
  response: AuthenticationResponseJSON,
): Promise<CheckedPasskey> {
  const challenge = await takeChallenge(ctx, settings, purpose, userId, response)
  const row = await passkeyByCredential(ctx, response.id)
  if (userId && row.userId !== userId) throw passkeyError('PASSKEY_NOT_FOUND')
  const rp = relyingParty(ctx, settings)
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: rp.origins,
    expectedRPID: rp.id,
    credential: toCredential(row),
    requireUserVerification: needsVerification(settings, purpose),
  }).catch(() => null)
  if (!result?.verified) throw passkeyError('PASSKEY_VERIFICATION_FAILED')
  const info = result.authenticationInfo
  // WebAuthn Level 3 forbids Backup Eligibility (deviceType) from changing after registration.
  if (info.credentialDeviceType !== row.deviceType)
    throw passkeyError('PASSKEY_VERIFICATION_FAILED')
  // Saved only if the counter is still the one checked, so two uses of a cloned key at the
  // same moment can't both pass the counter check.
  const moved = await ctx.context.store.updateMany(
    'passkey',
    [
      { field: 'id', value: row.id },
      { field: 'counter', value: row.counter },
    ],
    { counter: info.newCounter, lastUsedAt: ctx.context.now(), backedUp: info.credentialBackedUp },
  )
  if (moved !== 1) throw passkeyError('PASSKEY_VERIFICATION_FAILED')
  return { row, userVerified: info.userVerified }
}
