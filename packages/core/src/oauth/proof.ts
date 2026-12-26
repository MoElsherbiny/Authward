import { seal, unseal } from '../crypto/sealed'
import { AuthwardError } from '../domain/errors'
import type { EndpointContext } from '../http/endpoint'
import { getProvider } from './flow'
import type { ProviderSignIn } from './link-user'
import type { OAuthProfile, OAuthTokens } from './types'

const PURPOSE = 'oauth-proof'
/** Seconds between the provider's callback and the app that finishes the flow. */
const PROOF_TTL = 300
/** App links and `Location` headers this long pass everywhere; longer ones may be cut. */
const MAX_LENGTH = 6000

interface Proof {
  readonly providerId: string
  readonly profile: Omit<OAuthProfile, 'raw'>
  readonly tokens: Omit<OAuthTokens, 'raw'>
  readonly expiresAt: number
}

/**
 * Seals what a provider's callback proved, for a flow that ends in another program. Only
 * this server can read it. A very long ID token is left out: it is not needed again.
 */
export async function sealProviderProof(
  ctx: Pick<EndpointContext, 'context'>,
  input: ProviderSignIn,
): Promise<string> {
  const { raw: _profile, ...profile } = input.profile
  const { raw: _tokens, ...tokens } = input.tokens
  const proof: Proof = {
    providerId: input.provider.id,
    profile,
    tokens,
    expiresAt: ctx.context.now().getTime() + PROOF_TTL * 1000,
  }
  const sealed = await seal(ctx.context, PURPOSE, JSON.stringify(proof))
  if (sealed.length <= MAX_LENGTH) return sealed
  const short: Proof = { ...proof, tokens: { ...tokens, idToken: undefined } }
  return seal(ctx.context, PURPOSE, JSON.stringify(short))
}

const dateOf = (value: unknown): Date | undefined =>
  typeof value === 'string' ? new Date(value) : undefined

/**
 * Opens a proof from {@link sealProviderProof}. It can be opened more than once, so tie it to
 * a single-use code.
 * @throws AuthwardError INVALID_TOKEN when it was changed or has expired
 */
export async function openProviderProof(
  ctx: Pick<EndpointContext, 'context'>,
  sealed: string,
): Promise<ProviderSignIn> {
  const json = await unseal(ctx.context, PURPOSE, sealed)
  const proof = json ? (JSON.parse(json) as Proof) : null
  if (!proof || proof.expiresAt <= ctx.context.now().getTime())
    throw new AuthwardError('INVALID_TOKEN')
  return {
    provider: getProvider(ctx, proof.providerId),
    profile: { ...proof.profile, raw: {} },
    tokens: {
      ...proof.tokens,
      accessTokenExpiresAt: dateOf(proof.tokens.accessTokenExpiresAt),
      refreshTokenExpiresAt: dateOf(proof.tokens.refreshTokenExpiresAt),
      raw: {},
    },
  }
}
