import { AuthwardError } from '../domain/errors'
import { authUrl } from '../http/callback-url'
import type { EndpointContext } from '../http/endpoint'
import {
  authorizationURL,
  exchangeCode,
  forgetEndpoints,
  providerEndpoints,
  scopesFor,
} from './client'
import { fetchJsonValue } from './http'
import { verifyIdToken } from './id-token'
import { codeChallenge, randomToken } from './pkce'
import { proxiedCallback, proxiedState } from './proxy'
import { createOAuthState, type OAuthState, type OAuthStateInput } from './state'
import type { IdTokenClaims, OAuthProfile, OAuthProvider, OAuthTokens } from './types'

/**
 * Finds a configured provider.
 * @throws AuthwardError PROVIDER_NOT_FOUND
 */
export function getProvider(ctx: Pick<EndpointContext, 'context'>, id: string): OAuthProvider {
  const provider = ctx.context.resolved.socialProviders.get(id)
  if (!provider) throw new AuthwardError('PROVIDER_NOT_FOUND')
  return provider
}

/** The callback URL registered at the provider. */
export function redirectURIFor(ctx: EndpointContext, provider: OAuthProvider): string {
  return (
    provider.redirectURI ??
    proxiedCallback(ctx, provider.id) ??
    authUrl(ctx, `/callback/${provider.id}`)
  )
}

/** Options for {@link startOAuth}. */
export interface StartOptions extends Omit<OAuthStateInput, 'providerId' | 'nonce'> {
  /** Extra scopes to ask for, on top of the provider's defaults. */
  readonly scopes?: readonly string[]
  /** An email or user name the provider can fill in on its sign-in page. */
  readonly loginHint?: string
}

/** Creates the state and returns the URL that sends the user to the provider. */
export async function startOAuth(
  ctx: EndpointContext,
  provider: OAuthProvider,
  options: StartOptions,
): Promise<string> {
  const { scopes, loginHint, ...rest } = options
  const state = await createOAuthState(ctx, {
    ...rest,
    providerId: provider.id,
    nonce: provider.oidc && provider.nonce !== false ? randomToken() : undefined,
  })
  return authorizationURL(
    provider,
    {
      state: provider.redirectURI ? state.state : await proxiedState(ctx, provider.id, state.state),
      codeChallenge: provider.pkce === false ? undefined : await codeChallenge(state.codeVerifier),
      redirectURI: redirectURIFor(ctx, provider),
      scopes: scopesFor(provider, scopes),
      nonce: state.nonce,
      loginHint,
    },
    ctx.context.resolved.fetch,
  )
}

/** Every client id whose ID tokens this provider accepts. */
export function audiencesFor(provider: OAuthProvider): string[] {
  return [provider.clientId, ...(provider.audience ?? [])]
}

/**
 * Verifies an ID token from this provider. When it fails and the endpoints came from a
 * discovery document, they are read again once, in case the provider moved its keys.
 * @throws AuthwardError INVALID_ID_TOKEN
 */
export async function verifiedClaims(
  ctx: EndpointContext,
  provider: OAuthProvider,
  idToken: string,
  nonce: string | undefined,
): Promise<IdTokenClaims> {
  const { fetch } = ctx.context.resolved
  const check = async (): Promise<IdTokenClaims> =>
    verifyIdToken(idToken, {
      endpoints: await providerEndpoints(provider, fetch),
      audiences: audiencesFor(provider),
      nonce,
      now: ctx.context.now(),
      fetch,
    })
  const before = await providerEndpoints(provider, fetch)
  try {
    return await check()
  } catch (error) {
    if (typeof provider.endpoints !== 'function') throw error
    forgetEndpoints(provider)
    const after = await providerEndpoints(provider, fetch)
    if (after.jwks === before.jwks && after.issuer === before.issuer) throw error
    return check()
  }
}

/**
 * Checks the ID token, when there is one, then builds the profile.
 * @param nonce the nonce the ID token must carry, or `undefined` to skip that check
 * @throws AuthwardError INVALID_ID_TOKEN or USER_INFO_FAILED
 */
export async function profileFor(
  ctx: EndpointContext,
  provider: OAuthProvider,
  tokens: OAuthTokens,
  nonce: string | undefined,
): Promise<OAuthProfile> {
  const { fetch } = ctx.context.resolved
  const endpoints = await providerEndpoints(provider, fetch)
  let claims: IdTokenClaims | undefined
  if (tokens.idToken && endpoints.jwks)
    claims = await verifiedClaims(ctx, provider, tokens.idToken, nonce)
  else if (provider.oidc && endpoints.jwks) throw new AuthwardError('INVALID_ID_TOKEN')
  const headers = { authorization: `Bearer ${tokens.accessToken}` }
  const profile = await provider.getProfile({
    tokens,
    claims,
    getJson: (url, init = {}) =>
      fetchJsonValue(
        fetch,
        url,
        { ...init, headers: { ...headers, ...(init.headers as Record<string, string>) } },
        'USER_INFO_FAILED',
      ),
  })
  if (!profile.id) throw new AuthwardError('USER_INFO_FAILED')
  return profile
}

/**
 * Exchanges the callback's code and returns the provider profile.
 * @throws AuthwardError TOKEN_EXCHANGE_FAILED, INVALID_ID_TOKEN or USER_INFO_FAILED
 */
export async function completeOAuth(
  ctx: EndpointContext,
  provider: OAuthProvider,
  state: OAuthState,
  code: string,
): Promise<{ tokens: OAuthTokens; profile: OAuthProfile }> {
  const tokens = await exchangeCode(provider, ctx.context.resolved.fetch, {
    code,
    codeVerifier: state.codeVerifier,
    redirectURI: redirectURIFor(ctx, provider),
    now: ctx.context.now(),
  })
  return { tokens, profile: await profileFor(ctx, provider, tokens, state.nonce) }
}
