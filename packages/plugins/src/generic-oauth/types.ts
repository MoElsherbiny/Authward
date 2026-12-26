import type { OAuthProfile, ProfileInput, ProviderOptions } from '@authward/core'

/** One provider for {@link genericOAuth}. Give `discoveryUrl`, or the endpoints by hand. */
export interface GenericOAuthConfig extends ProviderOptions {
  /** The id in URLs and the account table, such as `keycloak`. Lowercase letters, digits, `-`. */
  readonly providerId: string
  /** The name shown to users. Default the id. */
  readonly name?: string
  /** The issuer, or its `/.well-known/openid-configuration` URL. Fetched on first use. */
  readonly discoveryUrl?: string
  readonly authorizationUrl?: string
  readonly tokenUrl?: string
  readonly userInfoUrl?: string
  /** Ends a token (RFC 7009), when an account is unlinked. Read from discovery when there is one. */
  readonly revocationUrl?: string
  /** The keys that sign ID tokens. With it, ID tokens are checked. */
  readonly jwksUrl?: string
  /** The `iss` ID tokens must carry. Needed with `jwksUrl` when there is no discovery. */
  readonly issuer?: string
  /** Default `post`. */
  readonly tokenAuth?: 'basic' | 'post'
  /** The name of the client id parameter, for providers that rename it. Default `client_id`. */
  readonly clientIdParam?: string
  /** How the token request is sent. Default `form`. */
  readonly tokenFormat?: 'form' | 'json'
  /** Default `true` with discovery or `jwksUrl`. Sends and checks a nonce. */
  readonly oidc?: boolean
  /**
   * Replaces the `email_verified` claim as the source for whether the email is verified.
   * Return `true` only when the provider guarantees it: a wrong `true` lets someone take over
   * an account. Not used with `getUserInfo`.
   */
  readonly isEmailVerified?: (profile: OAuthProfile) => boolean
  /**
   * Builds the profile yourself, for providers whose userinfo is not OpenID shaped.
   * Return `emailVerified: true` only when the provider guarantees it.
   */
  readonly getUserInfo?: (input: ProfileInput) => Promise<OAuthProfile>
}

/** Options for {@link genericOAuth}. */
export interface GenericOAuthOptions {
  /** One entry per OAuth or OpenID Connect provider. */
  readonly config: readonly GenericOAuthConfig[]
}
