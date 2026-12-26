/**
 * Short-lived JWTs and a JWKS endpoint for Authward. Use `jwt()` on the auth server,
 * and `createJwtVerifier` from `@authward/jwt/verify` on other services.
 * @module
 */

export type { ClientManageEndpoints } from './clients/manage-endpoints'
export type {
  ClientIdBody,
  CreateClientBody,
  RotateSecretBody,
  UpdateClientBody,
} from './clients/schemas'
export type { ClientTokenEndpoint } from './clients/token-endpoint'
export type {
  ClientCredentialsOptions,
  CreatedOAuthClient,
  PublicOAuthClient,
} from './clients/types'
export type { JwtEndpoints } from './endpoints'
export type { AuthorizeEndpoint, AuthorizePostEndpoint } from './oidc/authorize-endpoint'
export type { OidcClientEndpoints } from './oidc/client-endpoints'
export type {
  CreateOidcClientBody,
  OidcClientIdBody,
  OidcClientSettings,
  RotateOidcSecretBody,
  UpdateOidcClientBody,
} from './oidc/client-schemas'
export type {
  ConsentBody,
  ConsentEndpoints,
  ConsentInfo,
  ConsentQuery,
} from './oidc/consent-endpoints'
export type { DiscoveryEndpoints, OidcMetadata } from './oidc/discovery-endpoint'
export type { OidcProviderEndpoints } from './oidc/endpoints'
export type {
  LogoutBody,
  LogoutEndpoints,
  LogoutInfo,
  LogoutQuery,
} from './oidc/logout-endpoints'
export type { PushedRequestEndpoint } from './oidc/par-endpoint'
export type { RedirectKind } from './oidc/redirect-uri'
export type { RegisterBody, RegisterEndpoint } from './oidc/register-endpoint'
export type { ResourceEndpoints } from './oidc/resource-endpoints'
export type { OidcTokenEndpoint } from './oidc/token-endpoint'
export type {
  CreatedOidcClient,
  OidcClaimsBuilder,
  OidcClientDocumentOptions,
  OidcClientOrigin,
  OidcConsent,
  OidcGrantInfo,
  OidcProviderOptions,
  OidcRegistrationOptions,
  OidcRegistrationRequest,
  PublicOidcClient,
} from './oidc/types'
export type { UserConsentEndpoints } from './oidc/user-consents'
export { type ClientCredentialsEndpoints, type JwtPluginEndpoints, jwt } from './plugin'
export type { RotateKeysBody, SignBody, VerifyBody } from './schemas'
export type {
  JwtAlgorithm,
  JwtClaims,
  JwtOptions,
  JwtPayloadBuilder,
  JwtTokenType,
  PublicJwk,
} from './types'
export { type WellKnownSource, wellKnownHandler } from './well-known'
