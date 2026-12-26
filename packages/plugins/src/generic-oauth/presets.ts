import { AuthwardError, type OAuthProfile, type ProviderOptions } from '@authward/core'
import { httpsOrigin } from '@authward/core/social-providers'
import type { GenericOAuthConfig } from './types'

/** Options every preset takes: the provider options, plus the id and name to use. */
export interface PresetOptions extends ProviderOptions {
  /** The id in URLs and the account table. Default the preset's own, such as `okta`. */
  readonly providerId?: string
  /** The name shown to users. */
  readonly name?: string
}

/** Options for presets that need only a host. */
export interface DomainPresetOptions extends PresetOptions {
  /** The host, such as `login.example.com`. HTTPS, without a path or credentials. */
  readonly domain: string
}

const SEGMENT = /^[\w.-]+$/
const TENANT_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const POOL_ID = /^([a-z]{2}(?:-[a-z]+)+-\d+)_[0-9A-Za-z]+$/

function invalid(option: string, message: string): AuthwardError {
  return new AuthwardError('INVALID_OPTIONS', { message: `${option}: ${message}` })
}

/** One part of a path, such as a realm. It can't add parts of its own. */
function segment(value: string, option: string): string {
  if (!SEGMENT.test(value) || /^\.+$/.test(value))
    throw invalid(option, 'use letters, digits, "-", "_" and "." only.')
  return value
}

function preset(
  options: PresetOptions,
  defaults: { readonly providerId: string; readonly name: string; readonly discoveryUrl: string },
): GenericOAuthConfig {
  const { providerId = defaults.providerId, name = defaults.name, ...rest } = options
  return { ...rest, providerId, name, discoveryUrl: defaults.discoveryUrl }
}

/**
 * Auth0. `domain` is your tenant or custom domain, such as `acme.eu.auth0.com`.
 * @throws AuthwardError INVALID_OPTIONS for a bad domain
 * @see https://auth0.com/docs/get-started/applications/configure-applications-with-oidc-discovery
 */
export function auth0(options: DomainPresetOptions): GenericOAuthConfig {
  const { domain, ...rest } = options
  const discoveryUrl = httpsOrigin(domain, 'auth0.domain')
  return preset(rest, { providerId: 'auth0', name: 'Auth0', discoveryUrl })
}

/** Options for {@link okta}. */
export interface OktaOptions extends DomainPresetOptions {
  /** A custom authorization server's id, such as `default`. Without it, the org server is used. */
  readonly authorizationServerId?: string
}

/**
 * Okta. `domain` is your org's host, such as `acme.okta.com`.
 * @throws AuthwardError INVALID_OPTIONS for a bad domain or server id
 * @see https://developer.okta.com/docs/concepts/auth-servers/
 */
export function okta(options: OktaOptions): GenericOAuthConfig {
  const { domain, authorizationServerId: server, ...rest } = options
  const origin = httpsOrigin(domain, 'okta.domain')
  const discoveryUrl =
    server === undefined
      ? origin
      : `${origin}/oauth2/${segment(server, 'okta.authorizationServerId')}`
  return preset(rest, { providerId: 'okta', name: 'Okta', discoveryUrl })
}

/** Options for {@link keycloak}. */
export interface KeycloakOptions extends DomainPresetOptions {
  /** The realm users sign in to. */
  readonly realm: string
}

/**
 * Keycloak. A server that runs under a path, such as `/auth`, needs a plain
 * `genericOAuth` entry with `discoveryUrl` instead.
 * @throws AuthwardError INVALID_OPTIONS for a bad domain or realm
 * @see https://www.keycloak.org/securing-apps/oidc-layers
 */
export function keycloak(options: KeycloakOptions): GenericOAuthConfig {
  const { domain, realm, ...rest } = options
  const origin = httpsOrigin(domain, 'keycloak.domain')
  const discoveryUrl = `${origin}/realms/${segment(realm, 'keycloak.realm')}`
  return preset(rest, { providerId: 'keycloak', name: 'Keycloak', discoveryUrl })
}

/** Options for {@link entraId}. */
export interface EntraIdOptions extends PresetOptions {
  /** The directory (tenant) id, a GUID. For `common` and the like, use `microsoft()`. */
  readonly tenantId: string
}

/**
 * Microsoft Entra ID, for one tenant. Entra's email can be changed by a tenant's admin, so it
 * counts as unverified unless the optional `xms_edov` claim is on and true.
 * @throws AuthwardError INVALID_OPTIONS when `tenantId` is not a GUID
 * @see https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference
 */
export function entraId(options: EntraIdOptions): GenericOAuthConfig {
  const { tenantId, ...rest } = options
  if (!TENANT_ID.test(tenantId)) throw invalid('entraId.tenantId', 'pass the tenant id, a GUID.')
  const discoveryUrl = `https://login.microsoftonline.com/${tenantId.toLowerCase()}/v2.0`
  return {
    ...preset(rest, { providerId: 'entra-id', name: 'Microsoft Entra ID', discoveryUrl }),
    isEmailVerified: ({ raw }: OAuthProfile): boolean =>
      raw.xms_edov === true || raw.xms_edov === 'true',
  }
}

/** Options for {@link cognitoOidc}. */
export interface CognitoOidcOptions extends PresetOptions {
  /** The user pool id, such as `us-east-1_AbCdEf123`. */
  readonly userPoolId: string
}

/**
 * An Amazon Cognito user pool with the original issuer. The pool needs a domain. Its admins
 * and attribute mappings can set `email_verified`, so trust it as much as you trust them.
 * @throws AuthwardError INVALID_OPTIONS for a bad user pool id
 * @see https://docs.aws.amazon.com/cognito/latest/developerguide/federation-endpoints.html
 */
export function cognitoOidc(options: CognitoOidcOptions): GenericOAuthConfig {
  const { userPoolId, ...rest } = options
  const region = POOL_ID.exec(userPoolId)?.[1]
  if (!region) throw invalid('cognitoOidc.userPoolId', 'pass an id such as us-east-1_AbCdEf123.')
  const discoveryUrl = `https://cognito-idp.${region}.amazonaws.com/${userPoolId}`
  return preset(rest, { providerId: 'cognito-oidc', name: 'Amazon Cognito', discoveryUrl })
}

/** Options for {@link authentik}. */
export interface AuthentikOptions extends DomainPresetOptions {
  /** The application's slug. */
  readonly application: string
  /**
   * Believes authentik's `email_verified` claim. Default `false`: before 2025.10 authentik
   * always said true without checking. Turn it on only when your flows check emails.
   */
  readonly trustEmailVerified?: boolean
}

/**
 * authentik, with its default issuer mode (one issuer per provider).
 * @throws AuthwardError INVALID_OPTIONS for a bad domain or slug
 * @see https://docs.goauthentik.io/add-secure-apps/providers/oauth2/
 */
export function authentik(options: AuthentikOptions): GenericOAuthConfig {
  const { domain, application, trustEmailVerified, ...rest } = options
  const origin = httpsOrigin(domain, 'authentik.domain')
  const discoveryUrl = `${origin}/application/o/${segment(application, 'authentik.application')}`
  return {
    ...preset(rest, { providerId: 'authentik', name: 'authentik', discoveryUrl }),
    ...(trustEmailVerified ? {} : { isEmailVerified: (): boolean => false }),
  }
}

/**
 * ZITADEL. `domain` is your instance's domain, such as `acme.zitadel.cloud`.
 * @throws AuthwardError INVALID_OPTIONS for a bad domain
 * @see https://zitadel.com/docs/apis/openidoauth/endpoints
 */
export function zitadel(options: DomainPresetOptions): GenericOAuthConfig {
  const { domain, ...rest } = options
  const discoveryUrl = httpsOrigin(domain, 'zitadel.domain')
  return preset(rest, { providerId: 'zitadel', name: 'ZITADEL', discoveryUrl })
}

/**
 * OneLogin. `domain` is your account's host, such as `acme.onelogin.com`.
 * @throws AuthwardError INVALID_OPTIONS for a bad domain
 * @see https://developers.onelogin.com/openid-connect/api/provider-config
 */
export function oneLogin(options: DomainPresetOptions): GenericOAuthConfig {
  const { domain, ...rest } = options
  const discoveryUrl = `${httpsOrigin(domain, 'oneLogin.domain')}/oidc/2`
  return preset(rest, { providerId: 'onelogin', name: 'OneLogin', discoveryUrl })
}

/** Options for {@link pingOne}. */
export interface PingOneOptions extends PresetOptions {
  /** The environment id. */
  readonly environmentId: string
  /** Your region's host. Default `auth.pingone.com`, for North America. */
  readonly domain?: string
}

/**
 * PingOne. For a custom domain, whose issuer has no environment id, use a plain
 * `genericOAuth` entry with `discoveryUrl` instead.
 * @throws AuthwardError INVALID_OPTIONS for a bad domain or environment id
 * @see https://docs.pingidentity.com/pingone/integrations/p1_discovery_document_uri.html
 */
export function pingOne(options: PingOneOptions): GenericOAuthConfig {
  const { domain = 'auth.pingone.com', environmentId, ...rest } = options
  const origin = httpsOrigin(domain, 'pingOne.domain')
  const discoveryUrl = `${origin}/${segment(environmentId, 'pingOne.environmentId')}/as`
  return preset(rest, { providerId: 'pingone', name: 'PingOne', discoveryUrl })
}
