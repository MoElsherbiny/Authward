import { authUrl, createEndpoint, type Endpoint, type EndpointContext } from '@authward/core'
import { DPOP_ALGORITHMS } from '../dpop'
import { issuerOf } from '../settings'
import type { JwtAlgorithm } from '../types'
import { CLAIMS_SUPPORTED } from './claims'
import { CLIENT_ASSERTION_ALGORITHMS } from './client-proof'
import type { Provider } from './provider'
import { ACR } from './sign-ins'

/** The provider metadata (OpenID Connect Discovery 1.0 and RFC 8414). */
export type OidcMetadata = Readonly<Record<string, unknown>>

/** The two metadata routes: OpenID Connect's and OAuth's, with the same document. */
export type DiscoveryEndpoints = {
  readonly oidcConfiguration: Endpoint<
    '/.well-known/openid-configuration',
    'GET',
    undefined,
    undefined,
    OidcMetadata
  >
  readonly oauthServerMetadata: Endpoint<
    '/.well-known/oauth-authorization-server',
    'GET',
    undefined,
    undefined,
    OidcMetadata
  >
}

/** The ID token algorithms: the plugin's own first, and RS256, which every client knows. */
function idTokenAlgorithms(own: JwtAlgorithm): JwtAlgorithm[] {
  return [...new Set<JwtAlgorithm>([own, 'RS256', 'ES256', 'EdDSA'])]
}

const CLIENT_AUTH = ['client_secret_basic', 'client_secret_post', 'private_key_jwt']

function metadata(ctx: EndpointContext<unknown, unknown>, provider: Provider): OidcMetadata {
  ctx.setHeader('cache-control', 'public, max-age=300')
  const { jwt, settings, machines } = provider
  const link = (path: string): string => authUrl(ctx, path)
  const signing = [...CLIENT_ASSERTION_ALGORITHMS]
  return {
    issuer: issuerOf(jwt, ctx.context),
    authorization_endpoint: link('/oidc/authorize'),
    token_endpoint: link('/oidc/token'),
    userinfo_endpoint: link('/oidc/userinfo'),
    jwks_uri: link('/jwks'),
    revocation_endpoint: link('/oidc/revoke'),
    introspection_endpoint: link('/oidc/introspect'),
    end_session_endpoint: link('/oidc/logout'),
    pushed_authorization_request_endpoint: link('/oidc/par'),
    ...(settings.registrationScopes ? { registration_endpoint: link('/oidc/register') } : {}),
    client_id_metadata_document_supported: settings.documentScopes !== null,
    scopes_supported: [...settings.scopes],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: [
      'authorization_code',
      'refresh_token',
      ...(machines ? ['client_credentials'] : []),
    ],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: idTokenAlgorithms(jwt.algorithm),
    token_endpoint_auth_methods_supported: [...CLIENT_AUTH, 'none'],
    token_endpoint_auth_signing_alg_values_supported: signing,
    revocation_endpoint_auth_methods_supported: [...CLIENT_AUTH, 'none'],
    revocation_endpoint_auth_signing_alg_values_supported: signing,
    introspection_endpoint_auth_methods_supported: CLIENT_AUTH,
    introspection_endpoint_auth_signing_alg_values_supported: signing,
    dpop_signing_alg_values_supported: [...DPOP_ALGORITHMS],
    code_challenge_methods_supported: ['S256'],
    claims_supported: [...CLAIMS_SUPPORTED, ...settings.claimsSupported],
    acr_values_supported: Object.values(ACR),
    prompt_values_supported: ['none', 'login', 'consent', 'select_account'],
    authorization_response_iss_parameter_supported: true,
    backchannel_logout_supported: true,
    backchannel_logout_session_supported: true,
    claims_parameter_supported: false,
    request_parameter_supported: false,
    request_uri_parameter_supported: false,
  }
}

/**
 * The discovery documents. They live under the auth base path; when the issuer is the
 * site's origin, or a client looks at the root of the site, also serve them there with
 * `wellKnownHandler`.
 */
export function discoveryEndpoints(provider: Provider): DiscoveryEndpoints {
  return {
    /**
     * OpenID Connect discovery document: issuer, endpoints, supported scopes and signing
     * algorithms.
     */
    oidcConfiguration: createEndpoint(
      '/.well-known/openid-configuration',
      { method: 'GET', cors: true },
      (ctx): OidcMetadata => metadata(ctx, provider),
    ),
    /**
     * OAuth 2.0 authorization server metadata (RFC 8414), so clients can find the token, JWKS and
     * other endpoints.
     */
    oauthServerMetadata: createEndpoint(
      '/.well-known/oauth-authorization-server',
      { method: 'GET', cors: true },
      (ctx): OidcMetadata => metadata(ctx, provider),
    ),
  }
}
