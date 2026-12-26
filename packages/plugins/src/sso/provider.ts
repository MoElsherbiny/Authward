import {
  type AuthContext,
  AuthwardError,
  discoverEndpoints,
  type FetchFn,
  type IdTokenClaims,
  type OAuthProvider,
  openColumn,
  type ProfileInput,
  type ProviderEndpoints,
  type SealedColumn,
} from '@authward/core'
import { profileFromClaims, record } from '@authward/core/social-providers'
import { checkHost, defaultResolveHost, type ResolveHost } from '../shared/public-address'
import { isPublicHttpsUrl } from '../shared/public-url'
import type { SsoConnectionRow } from './types'

/** The key that seals client secrets at rest. */
export const SECRET_PURPOSE = 'sso-client-secret'
/** Where client secrets are kept, so a secret rotation can move them. */
export const SECRET_COLUMN: SealedColumn = {
  model: 'ssoConnection',
  field: 'clientSecret',
  purpose: SECRET_PURPOSE,
}
/**
 * Accounts are keyed by the connection's row id, not its provider id, so a new connection
 * that reuses a deleted one's provider id can't sign in to the old accounts.
 */
export const accountProviderId = (connectionId: string): string => `sso-${connectionId}`

const ONE_HOUR = 3_600_000

/**
 * Refuses a URL the server shouldn't fetch: not public https, or a host name that points at a
 * private address.
 */
async function assertPublic(url: string, resolve: ResolveHost | null): Promise<void> {
  if (!isPublicHttpsUrl(url) || (await checkHost(url, resolve)) !== 'public')
    throw new AuthwardError('PROVIDER_ERROR', { message: 'The issuer is not a public URL.' })
}

/**
 * Discovery documents by issuer, kept for an hour. A failed lookup is not kept. The issuer and
 * every URL the server fetches from its document must be public, so an organization admin
 * can't point the server at an internal service.
 */
export class DiscoveryCache {
  private readonly entries = new Map<string, { at: number; found: Promise<ProviderEndpoints> }>()

  /** `undefined` looks hosts up over DNS over HTTPS through the auth's `fetch`. */
  constructor(private readonly resolveHost: ResolveHost | null | undefined = undefined) {}

  private resolver(fetch: FetchFn): ResolveHost | null {
    return this.resolveHost === undefined ? defaultResolveHost(fetch) : this.resolveHost
  }

  /** Checks that `url` is a public https address whose host does not resolve privately. */
  checkPublic(fetch: FetchFn, url: string): Promise<void> {
    return assertPublic(url, this.resolver(fetch))
  }

  /** Wraps `fetch` so every outbound token, JWKS and userinfo fetch re-checks its host. */
  guardFetch(fetch: FetchFn): FetchFn {
    const resolve = this.resolver(fetch)
    return async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      await assertPublic(url, resolve)
      return fetch(input, init)
    }
  }

  /** The endpoints of an issuer. ID tokens are required, so `jwks_uri` must be listed. */
  get(fetch: FetchFn, issuer: string, now: number): Promise<ProviderEndpoints> {
    const hit = this.entries.get(issuer)
    if (hit && now - hit.at < ONE_HOUR) return hit.found
    const resolve = this.resolver(fetch)
    const found = this.discover(fetch, issuer, resolve)
    found.catch(() => this.entries.delete(issuer))
    this.entries.set(issuer, { at: now, found })
    return found
  }

  private async discover(fetch: FetchFn, issuer: string, resolve: ResolveHost | null) {
    await assertPublic(issuer, resolve)
    const endpoints = await discoverEndpoints(fetch, issuer)
    if (!endpoints.jwks)
      throw new AuthwardError('PROVIDER_ERROR', { message: 'The issuer lists no jwks_uri.' })
    if (!isPublicHttpsUrl(endpoints.authorization))
      throw new AuthwardError('PROVIDER_ERROR', {
        message: 'The authorization endpoint is not a public URL.',
      })
    const fetched = [endpoints.token, endpoints.jwks, endpoints.userInfo]
    for (const url of fetched) if (url !== undefined) await assertPublic(url, resolve)
    return endpoints
  }

  /** Forgets an issuer, after a connection changes. */
  forget(issuer: string): void {
    this.entries.delete(issuer)
  }
}

/**
 * Builds the profile from the verified ID token. Userinfo fills in only what the token left
 * out, and only when it is about the same `sub`.
 */
async function profileOf(
  input: ProfileInput,
  endpoints: ProviderEndpoints,
  groupsClaim: string | null,
  checkPublic: (url: string) => Promise<void>,
) {
  const claims: IdTokenClaims | undefined = input.claims
  if (!claims) throw new AuthwardError('INVALID_ID_TOKEN')
  const needsGroups = groupsClaim !== null && claims[groupsClaim] === undefined
  if (!endpoints.userInfo || (claims.email && !needsGroups)) return profileFromClaims(claims)
  await checkPublic(endpoints.userInfo)
  const request = input.getJson(endpoints.userInfo)
  // Groups are a bonus: without them roles stay as they are, and the sign-in still works.
  const info = record(claims.email ? await request.catch(() => ({})) : await request)
  if (info.sub !== claims.sub) return profileFromClaims(claims)
  return profileFromClaims({ ...info, ...claims })
}

/** The OAuth provider for a connection, built for one sign-in. */
export async function providerFor(
  context: AuthContext,
  cache: DiscoveryCache,
  row: SsoConnectionRow,
  redirectURI: string,
  disableSignUp: boolean,
): Promise<OAuthProvider> {
  const endpoints = await cache.get(context.resolved.fetch, row.issuer, context.now().getTime())
  const secret = await openColumn(context, SECRET_COLUMN, row)
  if (row.clientSecret && secret === null)
    throw new AuthwardError('INTERNAL_ERROR', { message: 'The client secret cannot be read.' })
  // An issuer that lists no methods means Basic, the default of OpenID Connect Discovery.
  const tokenAuth = row.tokenAuth ?? (endpoints.tokenAuthMethods ? undefined : 'basic')
  return {
    id: accountProviderId(row.id),
    name: row.name,
    clientId: row.clientId,
    ...(secret ? { clientSecret: secret } : {}),
    scopes: row.scopes,
    defaultScopes: ['openid', 'email', 'profile'],
    oidc: true,
    redirectURI,
    disableSignUp,
    endpoints,
    ...(tokenAuth ? { tokenAuth } : {}),
    getProfile: (input) =>
      profileOf(input, endpoints, row.groupsClaim, (url) =>
        cache.checkPublic(context.resolved.fetch, url),
      ),
  }
}
