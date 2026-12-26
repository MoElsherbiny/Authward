import type { PublicUser, ResolveHost } from '@authward/core'
import type { JSONWebKeySet } from 'jose'
import type { JwtAlgorithm } from '../types'

/** What a provider callback is told about one sign-in to an app. */
export interface OidcGrantInfo {
  readonly user: PublicUser
  readonly client: { readonly clientId: string; readonly name: string }
  readonly scopes: readonly string[]
  /** The API the token is for, or `null`. */
  readonly resource: string | null
}

/** Makes extra claims. Names the provider sets itself, such as `sub`, are ignored. */
export type OidcClaimsBuilder = (
  grant: OidcGrantInfo,
) => Record<string, unknown> | Promise<Record<string, unknown>>

/** An app that asks to register itself. */
export interface OidcRegistrationRequest {
  readonly name: string
  readonly redirectURIs: readonly string[]
  readonly scopes: readonly string[]
  /** The request's headers, for example to check an initial access token. */
  readonly headers: Headers
}

/** Settings of dynamic client registration (RFC 7591). */
export interface OidcRegistrationOptions {
  /** The scopes self-registered apps may ask for. Default `openid`, `profile` and `email`. */
  readonly scopes?: readonly string[]
  /** Decides who may register, for example by an initial access token. Default everyone. */
  readonly allow?: (request: OidcRegistrationRequest) => boolean | Promise<boolean>
}

/** Settings of Client ID Metadata Documents, where an app's id is the URL of its metadata. */
export interface OidcClientDocumentOptions {
  /** The scopes these apps may ask for. Default `openid`, `profile` and `email`. */
  readonly scopes?: readonly string[]
  /** Only take documents from these hosts and their subdomains. Default any public host. */
  readonly allowedHosts?: readonly string[]
}

/** Settings for the OpenID Connect provider. Turn it on with `jwt({ oidcProvider })`. */
export interface OidcProviderOptions {
  /**
   * Your sign-in page. A signed-out user is sent here with `callbackURL` set to the
   * authorize link; send them back to it after they sign in. When `prompt=login` is in the
   * query too, show the form even to a signed-in user. A path or a full URL.
   */
  readonly loginPage: string
  /**
   * Your consent page. It gets `consent_request` in the query: read it with
   * `GET /oidc/consent`, then answer with `POST /oidc/consent`.
   */
  readonly consentPage: string
  /**
   * Your page that asks "Sign out?". It gets `logout_request` in the query: read it with
   * `GET /oidc/logout/confirm`, then answer with `POST /oidc/logout/confirm`. Default a plain
   * built-in page.
   */
  readonly logoutPage?: string
  /** Scopes of your own, besides `openid`, `profile`, `email` and `offline_access`. */
  readonly scopes?: readonly string[]
  /** How long an access token lasts, in seconds. Default and maximum: the `jwt` `expiresIn`. */
  readonly accessTokenExpiresIn?: number
  /** How long an ID token lasts, in seconds. Default 10 minutes. */
  readonly idTokenExpiresIn?: number
  /** How long a refresh token family lasts, in seconds. Default 30 days. */
  readonly refreshTokenExpiresIn?: number
  /**
   * Lets apps use the `https` URL of a metadata document as their client id, the way MCP
   * clients identify themselves. Off by default. These apps always need the user's consent.
   */
  readonly clientIdMetadata?: OidcClientDocumentOptions
  /**
   * Lets apps register themselves at `POST /oidc/register` (RFC 7591). Off by default, and
   * deprecated for MCP in favour of `clientIdMetadata`. Self-registered apps are public
   * clients, can only ask for the scopes listed here, and always need the user's consent.
   */
  readonly dynamicRegistration?: OidcRegistrationOptions
  /**
   * APIs a client may ask a token for with the `resource` parameter (RFC 8707), such as
   * your MCP server's URL. The token's audience then names that API, so it is no good at
   * any other. Each is an `https` URL (or `http` on localhost) with no fragment.
   */
  readonly resources?: readonly string[]
  /** The most clients of each kind (yours, and self-registered ones). Default 100. */
  readonly maximumClients?: number
  /**
   * App schemes without a dot that redirect URIs may use, such as `cursor` for
   * `cursor://...`. A scheme with a dot, such as `com.example.app`, needs no entry here.
   */
  readonly appSchemes?: readonly string[]
  /** Decides who may sign in to which app. Asked on every sign-in and refresh. */
  readonly authorize?: (grant: OidcGrantInfo) => boolean | Promise<boolean>
  /** Extra claims for ID tokens, such as roles or a tenant id. */
  readonly getIdTokenClaims?: OidcClaimsBuilder
  /** Extra claims for `/oidc/userinfo`. */
  readonly getUserinfoClaims?: OidcClaimsBuilder
  /** Extra claims for access tokens. Every API that gets the token can read them. */
  readonly getAccessTokenClaims?: OidcClaimsBuilder
  /** Names of your extra claims, to list in the discovery document. */
  readonly claimsSupported?: readonly string[]
  /**
   * Host names on your own network that back-channel logout may call. Any other address must
   * be public, so a client's logout URI can't be used to reach your internal services.
   */
  readonly internalHosts?: readonly string[]
  /**
   * Looks up a host's addresses before the server calls it. Default the system's DNS, or DNS
   * over HTTPS. `null` skips the check, for servers behind a proxy that blocks private networks.
   */
  readonly resolveHost?: ResolveHost | null
}

/** The provider settings after defaults and checks. */
export interface ResolvedOidc {
  readonly loginPage: string
  readonly consentPage: string
  readonly logoutPage: string | null
  readonly scopes: ReadonlySet<string>
  readonly accessTokenExpiresIn: number
  readonly idTokenExpiresIn: number
  readonly refreshTokenExpiresIn: number
  readonly registrationScopes: ReadonlySet<string> | null
  readonly allowRegistration: OidcRegistrationOptions['allow']
  readonly documentScopes: ReadonlySet<string> | null
  readonly documentHosts: readonly string[] | null
  readonly maximumClients: number
  /** Normalised URL to the URL as configured, which goes into `aud`. */
  readonly resources: ReadonlyMap<string, string>
  readonly appSchemes: ReadonlySet<string>
  readonly authorize: OidcProviderOptions['authorize']
  readonly getIdTokenClaims: OidcClaimsBuilder | undefined
  readonly getUserinfoClaims: OidcClaimsBuilder | undefined
  readonly getAccessTokenClaims: OidcClaimsBuilder | undefined
  readonly claimsSupported: readonly string[]
  readonly internalHosts: ReadonlySet<string>
  readonly resolveHost: ResolveHost | null | undefined
}

/**
 * How a client was added: by your server, by itself through dynamic registration, or from
 * the metadata document its id points to.
 */
export type OidcClientOrigin = 'server' | 'dynamic' | 'metadata'

/** A client as your server sees it, without its secret's hash. */
export interface PublicOidcClient {
  readonly clientId: string
  readonly name: string
  readonly type: 'public' | 'confidential'
  readonly redirectURIs: readonly string[]
  readonly postLogoutRedirectURIs: readonly string[]
  readonly backchannelLogoutURI: string | null
  /** The algorithm of its ID tokens, or `null` for the plugin's own. */
  readonly idTokenAlgorithm: JwtAlgorithm | null
  /** The client's public keys, when it signs in with `private_key_jwt`. */
  readonly jwks: JSONWebKeySet | null
  readonly scopes: readonly string[]
  /** The APIs this client runs, whose tokens it may introspect. */
  readonly introspects: readonly string[]
  readonly skipConsent: boolean
  readonly origin: OidcClientOrigin
  readonly disabled: boolean
  readonly createdAt: Date
}

/** A new client. `clientSecret` is shown once and never stored. */
export interface CreatedOidcClient {
  readonly client: PublicOidcClient
  readonly clientSecret: string | null
}

/** A client the signed-in user has let in, for an "apps with access" page. */
export interface OidcConsent {
  readonly clientId: string
  readonly clientName: string
  /** Every scope the user agreed to for this app. */
  readonly scopes: readonly string[]
  /** The APIs the user let this app call. */
  readonly resources: readonly string[]
  /** `false` for an app that registered itself or came from a metadata document. */
  readonly verified: boolean
  readonly grantedAt: Date
}
