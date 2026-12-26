import { type EndpointContext, emitEvent, hashToken, isAuthwardError } from '@authward/core'
import {
  generateRegistrationOptions,
  type PublicKeyCredentialCreationOptionsJSON,
  type RegistrationResponseJSON,
  type VerifiedRegistrationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import { z } from 'zod'
import { checkAttestation } from './attestation'
import { newChallenge, takeChallenge } from './challenge'
import { passkeyError } from './errors'
import { relyingParty, requiresVerification } from './service'
import type { ChallengePurpose, PasskeyRow, ResolvedPasskey } from './types'

/** WebAuthn allows ids of 1,023 bytes, which is 1,364 characters. */
const MAX_ID_LENGTH = 1364

/** A WebAuthn response object; the WebAuthn library checks its contents. */
export const credentialJson = <T>(): z.ZodType<T, T> =>
  z.custom<T>((value) => {
    if (typeof value !== 'object' || value === null || !('id' in value)) return false
    const id = (value as { id: unknown }).id
    return typeof id === 'string' && id.length > 0 && id.length <= MAX_ID_LENGTH
  }) as z.ZodType<T, T>

/** Who a new passkey is for. */
export interface NewPasskeyOwner {
  /** What the challenge is bound to: the user's id, or the sign-up it belongs to. */
  readonly subject: string
  readonly email: string
  readonly name: string
  /** The user handle stored inside the passkey, base64url. */
  readonly userHandle: string
  readonly existing: readonly PasskeyRow[]
}

/** The user handle for an account: the one its passkeys have, or else the user id. */
export const handleOf = (userId: string, passkeys: readonly PasskeyRow[]): string =>
  passkeys[0]?.userHandle ?? isoBase64URL.fromUTF8String(userId)

/** Prompt options for making a passkey. */
export async function creationOptions(
  ctx: EndpointContext,
  settings: ResolvedPasskey,
  purpose: ChallengePurpose,
  owner: NewPasskeyOwner,
): Promise<PublicKeyCredentialCreationOptionsJSON> {
  const rp = relyingParty(ctx, settings)
  return generateRegistrationOptions({
    rpName: rp.name,
    rpID: rp.id,
    userName: owner.email,
    userDisplayName: owner.name || owner.email,
    userID: isoBase64URL.toBuffer(owner.userHandle),
    challenge: await newChallenge(ctx, settings, purpose, owner.subject),
    timeout: settings.timeout,
    attestationType: settings.attestation,
    excludeCredentials: owner.existing.map((row) => ({ id: row.credentialId })),
    authenticatorSelection: settings.authenticatorSelection,
  })
}

type Info = NonNullable<VerifiedRegistrationResponse['registrationInfo']>

/**
 * Checks a new passkey against this browser's challenge and the attestation policy.
 * @throws PASSKEY_CHALLENGE_EXPIRED, PASSKEY_VERIFICATION_FAILED or PASSKEY_NOT_ALLOWED
 */
export async function checkCreation(
  ctx: EndpointContext,
  settings: ResolvedPasskey,
  purpose: ChallengePurpose,
  subject: string,
  response: RegistrationResponseJSON,
): Promise<Info> {
  const challenge = await takeChallenge(ctx, settings, purpose, subject, response)
  const rp = relyingParty(ctx, settings)
  // The browser makes an automatic passkey without asking, so nobody touched the authenticator.
  // The user has just signed in, and using the passkey later is checked in full.
  const automatic = purpose === 'register-auto'
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: challenge,
    expectedOrigin: rp.origins,
    expectedRPID: rp.id,
    requireUserPresence: !automatic,
    requireUserVerification: !automatic && requiresVerification(settings),
  }).catch(() => null)
  const info = result?.registrationInfo
  if (!result?.verified || !info) throw passkeyError('PASSKEY_VERIFICATION_FAILED')
  await checkAttestation(settings, info)
  return info
}

/** Whether a passkey with this id is stored already. */
export async function isStored(ctx: EndpointContext, credentialId: string): Promise<boolean> {
  const where = [{ field: 'credentialIdHash', value: await hashToken(credentialId) }]
  return (await ctx.context.store.findOne('passkey', where)) !== null
}

/**
 * Saves a checked passkey for a user.
 * @throws PASSKEY_VERIFICATION_FAILED when it belongs to an account already
 */
export async function savePasskey(
  ctx: EndpointContext,
  info: Info,
  owner: { readonly userId: string; readonly userHandle: string; readonly name: string | null },
): Promise<PasskeyRow> {
  const { credential } = info
  const row = await ctx.context.store
    .create<PasskeyRow>('passkey', {
      ...owner,
      credentialId: credential.id,
      credentialIdHash: await hashToken(credential.id),
      publicKey: isoBase64URL.fromBuffer(credential.publicKey),
      counter: credential.counter,
      deviceType: info.credentialDeviceType,
      backedUp: info.credentialBackedUp,
      transports: credential.transports?.join(',') ?? null,
      aaguid: info.aaguid,
      attestationFormat: info.fmt,
      createdAt: ctx.context.now(),
      lastUsedAt: null,
    })
    .catch((error: unknown) => {
      if (isAuthwardError(error) && error.code === 'CONFLICT') return null
      throw error
    })
  if (!row) throw passkeyError('PASSKEY_VERIFICATION_FAILED')
  await emitEvent(ctx, { type: 'passkey.added', userId: owner.userId })
  return row
}
