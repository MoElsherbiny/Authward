import type { PluginRateLimit } from '@authward/core'
import {
  type AuthorizeEndpoint,
  type AuthorizePostEndpoint,
  authorizeEndpoint,
  authorizePostEndpoint,
} from './authorize-endpoint'
import { type OidcClientEndpoints, oidcClientEndpoints } from './client-endpoints'
import { type ConsentEndpoints, consentEndpoints } from './consent-endpoints'
import { type DiscoveryEndpoints, discoveryEndpoints } from './discovery-endpoint'
import { type LogoutEndpoints, logoutEndpoints } from './logout-endpoints'
import { type PushedRequestEndpoint, pushedRequestEndpoint } from './par-endpoint'
import type { Provider } from './provider'
import { type RegisterEndpoint, registerEndpoint } from './register-endpoint'
import { type ResourceEndpoints, resourceEndpoints } from './resource-endpoints'
import { type OidcTokenEndpoint, oidcTokenEndpoint } from './token-endpoint'
import { type UserConsentEndpoints, userConsentEndpoints } from './user-consents'

/** Every route of the OpenID Connect provider. */
export type OidcProviderEndpoints = ConsentEndpoints &
  DiscoveryEndpoints &
  LogoutEndpoints &
  OidcClientEndpoints &
  ResourceEndpoints &
  UserConsentEndpoints & {
    readonly oidcAuthorize: AuthorizeEndpoint
    readonly oidcAuthorizePost: AuthorizePostEndpoint
    readonly oidcPushedRequest: PushedRequestEndpoint
    readonly oidcToken: OidcTokenEndpoint
    readonly oidcRegister: RegisterEndpoint
  }

/** The provider routes, built from the `jwt` and provider settings. */
export function oidcProviderEndpoints(provider: Provider): OidcProviderEndpoints {
  return {
    oidcAuthorize: authorizeEndpoint(provider),
    oidcAuthorizePost: authorizePostEndpoint(),
    oidcPushedRequest: pushedRequestEndpoint(provider),
    oidcToken: oidcTokenEndpoint(provider),
    oidcRegister: registerEndpoint(provider),
    ...consentEndpoints(provider),
    ...discoveryEndpoints(provider),
    ...logoutEndpoints(provider),
    ...oidcClientEndpoints(provider),
    ...resourceEndpoints(provider),
    ...userConsentEndpoints(),
  }
}

/**
 * Per-minute limits on the provider routes, for each IP address. Routes that servers call for
 * all their users get high ones: their secrets have 256 random bits, so nobody can guess them.
 */
export const OIDC_RATE_LIMITS: readonly PluginRateLimit[] = [
  { path: '/oidc/authorize', window: 60, max: 60 },
  { path: '/oidc/par', window: 60, max: 600 },
  { path: '/oidc/token', window: 60, max: 600 },
  { path: '/oidc/userinfo', window: 60, max: 600 },
  { path: '/oidc/revoke', window: 60, max: 600 },
  { path: '/oidc/introspect', window: 60, max: 3000 },
  { path: '/oidc/register', window: 60, max: 5 },
  { path: '/oidc/consent', window: 60, max: 20 },
  { path: '/oidc/consents/revoke', window: 60, max: 10 },
  { path: '/oidc/logout', window: 60, max: 30 },
  { path: '/oidc/logout/confirm', window: 60, max: 20 },
]
