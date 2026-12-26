import {
  type EndpointContext,
  keyedHash,
  randomBytes,
  randomString,
  timingSafeEqual,
  utf8ToBytes,
} from '@authward/core'
import { decodeClientDataJSON, isoBase64URL } from '@simplewebauthn/server/helpers'
import { clearPluginCookie, readSignedCookie, setSignedCookie } from './cookie'
import { passkeyError } from './errors'
import type { ChallengePurpose, ResolvedPasskey } from './types'

/** Prompts one browser can have open at once for one purpose, such as sign-in tabs. */
const MAX_OPEN = 5
const HASH_PURPOSE = 'passkey-challenge'

const identifier = (purpose: ChallengePurpose, id: string): string => `passkey-${purpose}:${id}`
const subject = (id: string, userId: string | null, challenge: string): string =>
  `${id}:${userId ?? ''}:${challenge}`

/** Each purpose has its own cookie, so a step-up prompt doesn't end a waiting sign-in. */
const cookieOf = (purpose: ChallengePurpose): string => `passkey_${purpose.replace(/-/g, '_')}`

/** The ids of the challenges this browser was given for a purpose, newest first. */
async function openChallenges(ctx: EndpointContext, purpose: ChallengePurpose): Promise<string[]> {
  const value = await readSignedCookie(ctx, cookieOf(purpose))
  return value ? value.split('.').slice(0, MAX_OPEN) : []
}

async function keepChallenges(
  ctx: EndpointContext,
  settings: ResolvedPasskey,
  purpose: ChallengePurpose,
  ids: readonly string[],
): Promise<void> {
  const cookie = cookieOf(purpose)
  if (ids.length === 0) clearPluginCookie(ctx, cookie)
  else await setSignedCookie(ctx, cookie, ids.join('.'), settings.challengeExpiresIn)
}

/**
 * Makes a random WebAuthn challenge for one purpose and binds it to this browser with a
 * signed cookie. Only a keyed hash of it is stored, and it works once. Returns the raw bytes;
 * the browser sees them base64url-encoded, which is what {@link takeChallenge} checks.
 */
export async function newChallenge(
  ctx: EndpointContext,
  settings: ResolvedPasskey,
  purpose: ChallengePurpose,
  userId: string | null,
): Promise<Uint8Array<ArrayBuffer>> {
  const { context } = ctx
  const bytes = randomBytes(32)
  const challenge = isoBase64URL.fromBuffer(bytes)
  const id = randomString(24)
  await context.store.create('verification', {
    identifier: identifier(purpose, id),
    valueHash: await keyedHash(context, HASH_PURPOSE, subject(id, userId, challenge)),
    expiresAt: new Date(context.now().getTime() + settings.challengeExpiresIn * 1000),
  })
  const open = await openChallenges(ctx, purpose)
  await keepChallenges(ctx, settings, purpose, [id, ...open].slice(0, MAX_OPEN))
  return bytes
}

interface ChallengeRow extends Record<string, unknown> {
  readonly id: string
  readonly valueHash: string
  readonly expiresAt: Date
}

/** The challenge the authenticator signed, or null for a response that can't be read. */
function signedChallenge(response: SignedResponse): string | null {
  try {
    return decodeClientDataJSON(response.response.clientDataJSON).challenge
  } catch {
    return null
  }
}

/** The part of a passkey answer that names its challenge. */
export interface SignedResponse {
  readonly response: { readonly clientDataJSON: string }
}

/**
 * Finds this browser's live challenge behind an answer, and uses it up so the answer can't be
 * replayed. Each purpose keeps the challenges of a few open tabs.
 * @returns the challenge the answer must have signed
 * @throws PASSKEY_CHALLENGE_EXPIRED when it is not live any more, or
 * PASSKEY_VERIFICATION_FAILED when this browser was never given it
 */
export async function takeChallenge(
  ctx: EndpointContext,
  settings: ResolvedPasskey,
  purpose: ChallengePurpose,
  userId: string | null,
  response: SignedResponse,
): Promise<string> {
  const { store, now } = ctx.context
  const ids = await openChallenges(ctx, purpose)
  if (ids.length === 0) throw passkeyError('PASSKEY_CHALLENGE_EXPIRED')
  const challenge = signedChallenge(response)
  let expired = false
  for (const id of ids) {
    const row = await store.findOne<ChallengeRow>('verification', [
      { field: 'identifier', value: identifier(purpose, id) },
    ])
    const live = row !== null && row.expiresAt.getTime() > now().getTime()
    if (!live) expired = true
    if (!row || challenge === null) continue
    const hash = await keyedHash(ctx.context, HASH_PURPOSE, subject(id, userId, challenge))
    if (!timingSafeEqual(utf8ToBytes(hash), utf8ToBytes(row.valueHash))) continue
    await keepChallenges(
      ctx,
      settings,
      purpose,
      ids.filter((other) => other !== id),
    )
    const used = await store.deleteMany('verification', [{ field: 'id', value: row.id }])
    if (live && used > 0) return challenge
    throw passkeyError('PASSKEY_CHALLENGE_EXPIRED')
  }
  throw passkeyError(expired ? 'PASSKEY_CHALLENGE_EXPIRED' : 'PASSKEY_VERIFICATION_FAILED')
}
