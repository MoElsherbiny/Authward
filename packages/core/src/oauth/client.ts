import { AuthwardError } from '../domain/errors'
import { ProviderFailure } from './failure'
import { type FetchFn, fetchJson } from './http'
import type { OAuthProvider, OAuthTokens, ProviderEndpoints } from './types'

/** How long endpoints from a discovery document are kept, in milliseconds. */
const ENDPOINTS_TTL = 60 * 60 * 1000
/** How long the old ones serve after a failed refresh, before the next try. */
const RETRY_AFTER = 60 * 1000

const resolved = new WeakMap<OAuthProvider, { at: number; found: Promise<ProviderEndpoints> }>()

/** The provider's endpoints, looked up at most once an hour. */
export function providerEndpoints(
  provider: OAuthProvider,
  fetcher: FetchFn,
): Promise<ProviderEndpoints> {
  const { endpoints } = provider
  if (typeof endpoints !== 'function') return Promise.resolve(endpoints)
  const cached = resolved.get(provider)
  if (cached && Date.now() - cached.at < ENDPOINTS_TTL) return cached.found
  const entry = { at: Date.now(), found: endpoints(fetcher) }
  resolved.set(provider, entry)
  entry.found.catch(() => {
    // A failed lookup is tried again next time. A lookup that worked before still serves.
    if (cached) resolved.set(provider, { ...cached, at: Date.now() - ENDPOINTS_TTL + RETRY_AFTER })
    else resolved.delete(provider)
  })
  return cached ? entry.found.catch(() => cached.found) : entry.found
}

/** Looks the endpoints up again on the next use, after an answer suggests they moved. */
export function forgetEndpoints(provider: OAuthProvider): void {
  resolved.delete(provider)
}

/** The scopes to ask for: the provider's defaults, then the app's, then the request's. */
export function scopesFor(provider: OAuthProvider, extra: readonly string[] = []): string[] {
  const base = provider.disableDefaultScopes ? [] : provider.defaultScopes
  return [...new Set([...base, ...(provider.scopes ?? []), ...extra])]
}

/** What goes into an authorization URL. */
export interface AuthorizationRequest {
  readonly state: string
  /** Left out for a provider with `pkce: false`. */
  readonly codeChallenge: string | undefined
  readonly redirectURI: string
  readonly scopes: readonly string[]
  readonly nonce: string | undefined
  readonly loginHint: string | undefined
}

/** Builds the URL that sends the user to the provider, with PKCE S256 unless the provider turns it off. */
export async function authorizationURL(
  provider: OAuthProvider,
  request: AuthorizationRequest,
  fetcher: FetchFn,
): Promise<string> {
  const url = new URL((await providerEndpoints(provider, fetcher)).authorization)
  // The app's extra values come first, so they cannot replace state or PKCE.
  const params: Record<string, string | undefined> = {
    ...provider.authorizationParams,
    response_type: 'code',
    [provider.clientIdParam ?? 'client_id']: provider.clientId,
    redirect_uri: request.redirectURI,
    scope: request.scopes.join(provider.scopeSeparator ?? ' '),
    state: request.state,
    code_challenge: request.codeChallenge,
    code_challenge_method: request.codeChallenge && 'S256',
    nonce: request.nonce,
    login_hint: request.loginHint,
    response_mode: provider.responseMode === 'form_post' ? 'form_post' : undefined,
  }
  for (const [key, value] of Object.entries(params))
    if (value !== undefined && value !== '') url.searchParams.set(key, value)
  return url.toString()
}

const seconds = (value: unknown, now: Date): Date | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value > 0
    ? new Date(now.getTime() + value * 1000)
    : undefined

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

/**
 * Reads a token response into {@link OAuthTokens}. Scopes are split on spaces and commas,
 * because some providers take one and answer with the other.
 */
export function parseTokens(body: Readonly<Record<string, unknown>>, now: Date): OAuthTokens {
  const accessToken = text(body.access_token)
  // GitHub and a few others answer 200 with an `error`.
  if (!accessToken)
    throw new AuthwardError('TOKEN_EXCHANGE_FAILED', { cause: ProviderFailure.from(200, body) })
  return {
    accessToken,
    refreshToken: text(body.refresh_token),
    idToken: text(body.id_token),
    accessTokenExpiresAt: seconds(body.expires_in, now),
    refreshTokenExpiresAt: seconds(body.refresh_token_expires_in, now),
    scopes: (text(body.scope) ?? '').split(/[ ,]+/).filter(Boolean),
    tokenType: text(body.token_type),
    raw: body,
  }
}

/** `basic` only when the provider asks for it, or lists it and not `client_secret_post`. */
function usesBasic(provider: OAuthProvider, methods: readonly string[] | undefined): boolean {
  if (provider.tokenAuth) return provider.tokenAuth === 'basic'
  if (!methods || methods.includes('client_secret_post')) return false
  return methods.includes('client_secret_basic')
}

/**
 * How a provider's client proves who it is: a Basic header, or parameters in the body.
 * @param methods what the provider's discovery document lists
 */
export async function clientCredentials(
  provider: OAuthProvider,
  methods?: readonly string[],
): Promise<{
  headers: Record<string, string>
  params: Record<string, string>
}> {
  const secret = provider.getClientSecret ? await provider.getClientSecret() : provider.clientSecret
  if (secret !== undefined && usesBasic(provider, methods)) {
    const encoded = `${encodeURIComponent(provider.clientId)}:${encodeURIComponent(secret)}`
    return { headers: { authorization: `Basic ${btoa(encoded)}` }, params: {} }
  }
  const id = { [provider.clientIdParam ?? 'client_id']: provider.clientId }
  return { headers: {}, params: secret === undefined ? id : { ...id, client_secret: secret } }
}

async function tokenRequest(
  provider: OAuthProvider,
  fetcher: FetchFn,
  params: Record<string, string>,
  code: string,
): Promise<Record<string, unknown>> {
  const endpoints = await providerEndpoints(provider, fetcher)
  const refreshing = params.grant_type === 'refresh_token'
  const url = refreshing ? (endpoints.refresh ?? endpoints.token) : endpoints.token
  const client = await clientCredentials(provider, endpoints.tokenAuthMethods)
  const values = { ...params, ...client.params }
  const json = provider.tokenFormat === 'json'
  const headers = {
    ...provider.tokenHeaders,
    ...client.headers,
    'content-type': json ? 'application/json' : 'application/x-www-form-urlencoded',
  }
  const body = json ? JSON.stringify(values) : new URLSearchParams(values)
  return fetchJson(fetcher, url, { method: 'POST', headers, body }, code)
}

/**
 * Exchanges an authorization code for tokens, sending the PKCE code verifier.
 * @throws AuthwardError TOKEN_EXCHANGE_FAILED
 */
export async function exchangeCode(
  provider: OAuthProvider,
  fetcher: FetchFn,
  input: { code: string; codeVerifier: string; redirectURI: string; now: Date },
): Promise<OAuthTokens> {
  const body = await tokenRequest(
    provider,
    fetcher,
    {
      grant_type: 'authorization_code',
      code: input.code,
      ...(provider.pkce === false ? {} : { code_verifier: input.codeVerifier }),
      redirect_uri: input.redirectURI,
    },
    'TOKEN_EXCHANGE_FAILED',
  )
  return parseTokens(body, input.now)
}

/**
 * Gets a new access token with a refresh token.
 * @throws AuthwardError TOKEN_REFRESH_FAILED
 */
export async function refreshTokens(
  provider: OAuthProvider,
  fetcher: FetchFn,
  refreshToken: string,
  now: Date,
): Promise<OAuthTokens> {
  const body = await tokenRequest(
    provider,
    fetcher,
    { grant_type: 'refresh_token', refresh_token: refreshToken },
    'TOKEN_REFRESH_FAILED',
  )
  try {
    return parseTokens(body, now)
  } catch (cause) {
    throw new AuthwardError('TOKEN_REFRESH_FAILED', { cause })
  }
}
