import { timingSafeEqual } from '../../crypto/constant-time'
import { bytesToBase64Url, utf8ToBytes } from '../../crypto/encoding'
import { AuthwardError } from '../../domain/errors'
import { checkCallbackURL } from '../../http/callback-url'
import { createEndpoint, type Endpoint, type EndpointContext } from '../../http/endpoint'
import { providerEndpoints } from '../../oauth/client'
import { reportOAuthFailure } from '../../oauth/failure'
import { getProvider, startOAuth, verifiedClaims } from '../../oauth/flow'
import { decodeJwt } from '../../oauth/jwt'
import { userForProfile } from '../../oauth/link-user'
import type { IdTokenClaims, OAuthProvider, OAuthTokens } from '../../oauth/types'
import type { SessionData } from '../../session/session-data'
import { completeSignIn } from '../../sign-in/gate'
import type { SignInChallenge } from '../../sign-in/types'
import { claimOnce } from '../../verification/claim'
import { type IdTokenInput, signInSocialBody } from './schemas'

/** What `signInSocial` answers when it sends the user to the provider. */
export interface SocialRedirect {
  /** The provider's sign-in page. */
  readonly url: string
  /** `true` when the client should follow `url` by itself. */
  readonly redirect: boolean
}

/** What `signInSocial` can answer. */
export type SignInSocialResult = SocialRedirect | SessionData | SignInChallenge

/** Seconds a used token is remembered past its expiry, for clocks that differ. */
const SLACK = 120

/** Refuses an ID token that already signed someone in, keyed on its canonical signing input. */
async function useOnce(ctx: EndpointContext, claims: IdTokenClaims, token: string): Promise<void> {
  const left = Math.max(0, Math.ceil(claims.exp - ctx.context.now().getTime() / 1000))
  const signingInput = token.slice(0, token.lastIndexOf('.'))
  if (!(await claimOnce(ctx.context, 'id-token', signingInput, left + SLACK)))
    throw new AuthwardError('INVALID_ID_TOKEN')
}

/** OIDC Core §3.1.3.6: left half of hash(accessToken), matching the ID token's `at_hash`. */
async function verifyAtHash(
  token: string,
  expected: string,
  accessToken: string,
): Promise<boolean> {
  const alg = decodeJwt(token).header.alg
  const hash = alg === 'EdDSA' ? 'SHA-512' : 'SHA-256'
  const digest = new Uint8Array(await crypto.subtle.digest(hash, utf8ToBytes(accessToken)))
  const actual = bytesToBase64Url(digest.subarray(0, digest.length / 2))
  return timingSafeEqual(utf8ToBytes(actual), utf8ToBytes(expected))
}

async function verifiedAccessToken(
  token: string,
  claims: IdTokenClaims,
  accessToken: string | undefined,
): Promise<string> {
  if (!accessToken) return ''
  const expected = claims.at_hash
  if (typeof expected !== 'string' || expected === '') return ''
  if (!(await verifyAtHash(token, expected, accessToken)))
    throw new AuthwardError('INVALID_ID_TOKEN')
  return accessToken
}

async function signInWithIdToken(
  ctx: EndpointContext,
  provider: OAuthProvider,
  input: IdTokenInput,
): Promise<SessionData | SignInChallenge> {
  const endpoints = await providerEndpoints(provider, ctx.context.resolved.fetch)
  if (!endpoints.jwks) throw new AuthwardError('INVALID_ID_TOKEN')
  const claims = await verifiedClaims(ctx, provider, input.token, input.nonce)
  const accessToken = await verifiedAccessToken(input.token, claims, input.accessToken)
  await useOnce(ctx, claims, input.token)
  const tokens: OAuthTokens = {
    accessToken,
    // Only store refreshToken when accessToken ownership was cryptographically bound via at_hash.
    refreshToken: accessToken ? input.refreshToken : undefined,
    idToken: input.token,
    accessTokenExpiresAt: undefined,
    refreshTokenExpiresAt: undefined,
    scopes: [],
    tokenType: undefined,
    raw: {},
  }
  const profile = await provider.getProfile({
    // Nothing proves the access token belongs to the same user, so it is only stored.
    tokens: { ...tokens, accessToken: '' },
    claims,
    getJson: () => Promise.reject(new AuthwardError('USER_INFO_FAILED')),
  })
  if (!profile.id) throw new AuthwardError('USER_INFO_FAILED')
  const { user } = await userForProfile(ctx, { provider, profile, tokens })
  return completeSignIn(ctx, user, provider.id)
}

/**
 * `POST /sign-in/social`: starts a sign-in with a provider such as Google. It answers the
 * provider URL to send the user to. Native and one-tap apps can send the provider's ID
 * token instead, which is checked against the provider's keys, works once and signs in at once.
 * @throws AuthwardError PROVIDER_NOT_FOUND or INVALID_CALLBACK_URL
 */
export const signInSocial: Endpoint<
  '/sign-in/social',
  'POST',
  typeof signInSocialBody,
  undefined,
  SignInSocialResult
> = createEndpoint(
  '/sign-in/social',
  { method: 'POST', body: signInSocialBody },
  async (ctx): Promise<SignInSocialResult> => {
    const { body } = ctx
    const provider = getProvider(ctx, body.provider)
    if (body.idToken) {
      try {
        return await signInWithIdToken(ctx, provider, body.idToken)
      } catch (error) {
        await reportOAuthFailure(ctx, { providerId: provider.id, error })
        throw error
      }
    }
    const url = await startOAuth(ctx, provider, {
      callbackURL: checkCallbackURL(ctx, body.callbackURL),
      errorCallbackURL: checkCallbackURL(ctx, body.errorCallbackURL),
      newUserCallbackURL: checkCallbackURL(ctx, body.newUserCallbackURL),
      linkUserId: undefined,
      ...(body.scopes ? { scopes: body.scopes } : {}),
      ...(body.loginHint ? { loginHint: body.loginHint } : {}),
    })
    return { url, redirect: body.disableRedirect !== true }
  },
)
