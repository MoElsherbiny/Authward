import { AuthwardError, authOrigin, type EndpointContext, hashToken } from '@authward/core'
import type { AuthenticatorTransport, WebAuthnCredential } from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import { passkeyError } from './errors'
import type { Passkey, PasskeyOptions, PasskeyRow, ResolvedPasskey } from './types'

const invalid = (message: string): AuthwardError =>
  new AuthwardError('INVALID_OPTIONS', { message: `passkey: ${message}` })

function relatedOrigins(origins: readonly string[]): readonly string[] {
  for (const origin of origins)
    if (!URL.canParse(origin) || new URL(origin).origin !== origin || !/^https:/.test(origin))
      throw invalid(`relatedOrigins has "${origin}". Use origins such as "https://example.com".`)
  return origins
}

function checkAttestationOptions(options: PasskeyOptions): void {
  if (!options.allowedAaguids && !options.verifyAttestation) return
  if ((options.attestation ?? 'none') === 'none')
    throw invalid('set attestation to "direct" or "enterprise" to check authenticators.')
}

/**
 * Fills in the defaults and checks the options.
 * @throws AuthwardError INVALID_OPTIONS
 */
export function resolvePasskey(options: PasskeyOptions): ResolvedPasskey {
  const { origin, allowedAaguids, signUp } = options
  checkAttestationOptions(options)
  return {
    rpID: options.rpID,
    rpName: options.rpName,
    origin: origin === undefined ? undefined : typeof origin === 'string' ? [origin] : origin,
    relatedOrigins: relatedOrigins(options.relatedOrigins ?? []),
    authenticatorSelection: options.authenticatorSelection ?? {
      residentKey: 'preferred',
      userVerification: 'preferred',
    },
    attestation: options.attestation ?? 'none',
    allowedAaguids: allowedAaguids ? new Set(allowedAaguids.map((id) => id.toLowerCase())) : null,
    attestationRoots: options.attestationRoots ?? {},
    verifyAttestation: options.verifyAttestation,
    signUp: signUp ? { ...signUp, expiresIn: signUp.expiresIn ?? 1800 } : null,
    timeout: options.timeout ?? 60_000,
    challengeExpiresIn: options.challengeExpiresIn ?? 300,
    maxPasskeys: options.maxPasskeys ?? 20,
  }
}

/** Whether the server insists that the authenticator checked a PIN, face or fingerprint. */
export const requiresVerification = (settings: ResolvedPasskey): boolean =>
  settings.authenticatorSelection.userVerification === 'required'

/** Who the passkey belongs to: the domain and the origins allowed to use it. */
export interface RelyingParty {
  readonly id: string
  readonly name: string
  readonly origins: string[]
}

/** Works out the relying party for this request. */
export function relyingParty(ctx: EndpointContext, settings: ResolvedPasskey): RelyingParty {
  const origin = authOrigin(ctx)
  const trusted = ctx.context.trustedOrigins.filter((item) => !item.includes('*'))
  const own = settings.origin ?? [origin, ...trusted]
  return {
    id: settings.rpID ?? new URL(origin).hostname,
    name: settings.rpName ?? ctx.context.appName,
    origins: [...new Set([...own, ...settings.relatedOrigins])],
  }
}

const transportsOf = (row: PasskeyRow): AuthenticatorTransport[] =>
  row.transports ? (row.transports.split(',') as AuthenticatorTransport[]) : []

/** The stored passkey in the shape the WebAuthn library checks against. */
export function toCredential(row: PasskeyRow): WebAuthnCredential {
  return {
    id: row.credentialId,
    publicKey: isoBase64URL.toBuffer(row.publicKey),
    counter: row.counter,
    transports: transportsOf(row),
  }
}

/** The passkey as its owner sees it, without the key or the counter. */
export function toPublic(row: PasskeyRow): Passkey {
  return {
    id: row.id,
    name: row.name,
    deviceType: row.deviceType,
    backedUp: row.backedUp,
    transports: transportsOf(row),
    aaguid: row.aaguid,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  }
}

/** Every passkey of one user. */
export function userPasskeys(ctx: EndpointContext, userId: string): Promise<PasskeyRow[]> {
  return ctx.context.store.findMany<PasskeyRow>('passkey', {
    where: [{ field: 'userId', value: userId }],
  })
}

/**
 * Finds one of the user's passkeys by id.
 * @throws PASSKEY_NOT_FOUND when it doesn't exist or belongs to someone else
 */
export async function ownPasskey(
  ctx: EndpointContext,
  userId: string,
  id: string,
): Promise<PasskeyRow> {
  const row = await ctx.context.store.findOne<PasskeyRow>('passkey', [{ field: 'id', value: id }])
  if (!row || row.userId !== userId) throw passkeyError('PASSKEY_NOT_FOUND')
  return row
}

/** Finds the passkey an authenticator answered with. */
export async function passkeyByCredential(
  ctx: EndpointContext,
  credentialId: string,
): Promise<PasskeyRow> {
  const row = await ctx.context.store.findOne<PasskeyRow>('passkey', [
    { field: 'credentialIdHash', value: await hashToken(credentialId) },
  ])
  if (!row) throw passkeyError('PASSKEY_NOT_FOUND')
  return row
}
