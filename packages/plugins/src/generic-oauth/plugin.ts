import {
  type AuthPlugin,
  AuthwardError,
  discoverEndpoints,
  type FetchFn,
  type OAuthProvider,
  type ProviderEndpoints,
} from '@authward/core'
import { oidcProfile } from '@authward/core/social-providers'
import type { GenericOAuthConfig, GenericOAuthOptions } from './types'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function invalid(id: string, message: string): AuthwardError {
  return new AuthwardError('INVALID_OPTIONS', { message: `genericOAuth "${id}": ${message}` })
}

/** Enforces HTTPS (allowing localhost/loopback for local development and tests) and forbids credentials. */
function checkHttpsUrl(id: string, field: string, value: string): string {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw invalid(id, `${field} is not a valid URL.`)
  }
  const local = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)
  if ((url.protocol !== 'https:' && !local) || url.username || url.password)
    throw invalid(id, `${field} must use https without embedded credentials.`)
  return value
}

function optionalHttps(id: string, field: string, value: string | undefined): string | undefined {
  return value === undefined ? undefined : checkHttpsUrl(id, field, value)
}

function manualEndpoints(config: GenericOAuthConfig): ProviderEndpoints {
  const { authorizationUrl, tokenUrl, providerId } = config
  if (!authorizationUrl || !tokenUrl)
    throw invalid(providerId, 'give discoveryUrl, or authorizationUrl and tokenUrl.')
  if (config.jwksUrl && !config.issuer) throw invalid(providerId, 'jwksUrl needs issuer.')
  const authorization = checkHttpsUrl(providerId, 'authorizationUrl', authorizationUrl)
  const token = checkHttpsUrl(providerId, 'tokenUrl', tokenUrl)
  const userInfo = optionalHttps(providerId, 'userInfoUrl', config.userInfoUrl)
  const revocation = optionalHttps(providerId, 'revocationUrl', config.revocationUrl)
  const jwks = optionalHttps(providerId, 'jwksUrl', config.jwksUrl)
  const issuer = optionalHttps(providerId, 'issuer', config.issuer)
  return {
    authorization,
    token,
    ...(userInfo ? { userInfo } : {}),
    ...(revocation ? { revocation } : {}),
    ...(jwks ? { jwks } : {}),
    ...(issuer ? { issuer } : {}),
  }
}

function endpointsFor(
  config: GenericOAuthConfig,
): ProviderEndpoints | ((fetch: FetchFn) => Promise<ProviderEndpoints>) {
  const { discoveryUrl, providerId } = config
  if (!discoveryUrl) return manualEndpoints(config)
  const checkedDiscovery = checkHttpsUrl(providerId, 'discoveryUrl', discoveryUrl)
  const userInfo = optionalHttps(providerId, 'userInfoUrl', config.userInfoUrl)
  const revocation = optionalHttps(providerId, 'revocationUrl', config.revocationUrl)
  return async (fetch) => {
    const found = await discoverEndpoints(fetch, checkedDiscovery)
    return {
      ...found,
      ...(userInfo ? { userInfo } : {}),
      ...(revocation ? { revocation } : {}),
    }
  }
}

function toProvider(config: GenericOAuthConfig): OAuthProvider {
  // What is left, such as `pkce`, `clientIdParam` and `tokenFormat`, is a provider option already.
  const { providerId, name, discoveryUrl, getUserInfo: _custom, ...rest } = config
  const endpoints = endpointsFor(config)
  const oidc = config.oidc ?? Boolean(discoveryUrl || config.jwksUrl)
  let userInfo: string | undefined =
    typeof endpoints === 'function' ? undefined : endpoints.userInfo
  return {
    ...rest,
    id: providerId,
    name: name ?? providerId,
    oidc,
    defaultScopes: oidc ? ['openid', 'email', 'profile'] : [],
    endpoints:
      typeof endpoints === 'function'
        ? async (fetch) => {
            const found = await endpoints(fetch)
            userInfo = found.userInfo
            return found
          }
        : endpoints,
    getProfile: async (input) => {
      if (config.getUserInfo) return config.getUserInfo(input)
      const profile = await oidcProfile(input, userInfo)
      if (!config.isEmailVerified) return profile
      const emailVerified = profile.email !== undefined && config.isEmailVerified(profile)
      return { ...profile, emailVerified }
    },
  }
}

/**
 * Adds any OAuth 2.0 or OpenID Connect provider, such as Keycloak, Okta, Auth0 or your own.
 * With `discoveryUrl`, the endpoints and keys are read from the provider's discovery
 * document, and ID tokens are checked. Each provider gets the same callback,
 * `/callback/{providerId}`, and the same state, PKCE and linking rules as built-in ones.
 * @example
 * plugins: [genericOAuth({ config: [{ providerId: 'keycloak', clientId, clientSecret,
 *   discoveryUrl: 'https://id.example.com/realms/main' }] })]
 */
export function genericOAuth(options: GenericOAuthOptions): AuthPlugin {
  return { id: 'generic-oauth', socialProviders: options.config.map(toProvider) }
}
