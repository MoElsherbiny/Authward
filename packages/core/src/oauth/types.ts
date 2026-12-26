import type { FetchFn } from './http'

/** Where a provider's OAuth and OpenID Connect endpoints live. */
export interface ProviderEndpoints {
  /** The page users are sent to, to approve the sign-in. */
  readonly authorization: string
  /** Where the code is exchanged for tokens. */
  readonly token: string
  /** Where tokens are refreshed, when that is not the token endpoint. */
  readonly refresh?: string
  /** Returns the profile, for providers without ID tokens or with extra fields. */
  readonly userInfo?: string
  /** Ends a token (RFC 7009). Called when an account is unlinked or its user is deleted. */
  readonly revocation?: string
  /** The public keys that sign ID tokens. Needed to accept ID tokens. */
  readonly jwks?: string
  /** The ways the token endpoint takes the client secret, from the discovery document. */
  readonly tokenAuthMethods?: readonly string[]
  /** The `iss` value ID tokens must carry. A function can accept several, such as one per tenant. */
  readonly issuer?: string | ((issuer: string, claims: IdTokenClaims) => boolean)
}

/** The tokens a provider returns. */
export interface OAuthTokens {
  readonly accessToken: string
  readonly refreshToken: string | undefined
  readonly idToken: string | undefined
  readonly accessTokenExpiresAt: Date | undefined
  readonly refreshTokenExpiresAt: Date | undefined
  readonly scopes: readonly string[]
  readonly tokenType: string | undefined
  /** The full token response, for fields a provider adds. */
  readonly raw: Readonly<Record<string, unknown>>
}

/** Verified claims of an ID token. */
export interface IdTokenClaims {
  readonly iss: string
  readonly sub: string
  readonly aud: string | readonly string[]
  readonly exp: number
  readonly iat?: number
  readonly nonce?: string
  readonly email?: string
  readonly email_verified?: boolean | string
  readonly name?: string
  readonly picture?: string
  readonly [claim: string]: unknown
}

/** A provider profile in the one shape Authward needs. */
export interface OAuthProfile {
  /** The provider's stable id for the user. */
  readonly id: string
  /** Missing when the provider would not share it. */
  readonly email: string | undefined
  /** True only when the provider says it checked the email. */
  readonly emailVerified: boolean
  readonly name: string | undefined
  readonly image: string | undefined
  /** The provider's own profile, for `mapProfileToUser`. */
  readonly raw: Readonly<Record<string, unknown>>
}

/** What a provider's `getProfile` receives. */
export interface ProfileInput {
  readonly tokens: OAuthTokens
  /** The verified ID token claims, for OpenID Connect providers. */
  readonly claims: IdTokenClaims | undefined
  /** Sends a request with the access token and returns the JSON. */
  readonly getJson: (url: string, init?: RequestInit) => Promise<unknown>
}

/** What a provider's `revokeToken` receives. */
export interface RevokeInput {
  readonly token: string
  /** `refresh_token` or `access_token`. */
  readonly hint: string
  readonly fetch: FetchFn
}

/** Options every provider takes. */
export interface ProviderOptions {
  /** The client id from the provider's developer console. */
  readonly clientId: string
  /** Not needed for providers that sign in with PKCE only. */
  readonly clientSecret?: string
  /** Scopes added to the provider's defaults. */
  readonly scopes?: readonly string[]
  /** Use only the scopes you pass, without the defaults. */
  readonly disableDefaultScopes?: boolean
  /** A fixed redirect URI. Default `{baseURL}{basePath}/callback/{id}`. */
  readonly redirectURI?: string
  /** Extra values for the authorization URL, such as `{ prompt: 'select_account' }`. */
  readonly authorizationParams?: Readonly<Record<string, string>>
  /**
   * Sends PKCE (S256) with the sign-in. On by default. Turn it off only for a provider that
   * refuses the extra parameters; `state`, and the nonce where there is one, still protect the
   * sign-in, and a client secret is then required.
   */
  readonly pkce?: boolean
  /** Refuse new users from this provider; existing users can still sign in. */
  readonly disableSignUp?: boolean
  /** Other client ids whose ID tokens are accepted, such as your iOS and Android apps. */
  readonly audience?: readonly string[]
  /** Extra user fields from the provider's profile, such as `{ locale: profile.raw.locale }`. */
  readonly mapProfileToUser?: (
    profile: OAuthProfile,
  ) => Readonly<Record<string, unknown>> | Promise<Readonly<Record<string, unknown>>>
}

/**
 * An OAuth 2.0 or OpenID Connect provider. First-party providers are built with this
 * shape, and so is any provider you add yourself.
 */
export interface OAuthProvider extends ProviderOptions {
  /** The id in URLs and the account table, such as `github`. */
  readonly id: string
  /** The name shown to users, such as `GitHub`. */
  readonly name: string
  /** The endpoints, or a function that finds them, for example from a discovery document. */
  readonly endpoints: ProviderEndpoints | ((fetch: FetchFn) => Promise<ProviderEndpoints>)
  readonly defaultScopes: readonly string[]
  /**
   * How the client secret is sent to the token endpoint. Default `post`, or `basic` when the
   * discovery document lists only that.
   */
  readonly tokenAuth?: 'basic' | 'post'
  /** Sends `nonce` and checks it in the ID token. True for OpenID Connect providers. */
  readonly oidc?: boolean
  /** Set `false` for OpenID providers that do not echo the nonce back. Default `true`. */
  readonly nonce?: boolean
  /** Some providers post the callback as a form, such as Apple with `response_mode=form_post`. */
  readonly responseMode?: 'query' | 'form_post'
  /** The scope separator. Default a space. */
  readonly scopeSeparator?: string
  /** Builds the profile from the tokens. */
  readonly getProfile: (input: ProfileInput) => Promise<OAuthProfile>
  /** The name of the client id parameter, for providers that rename it, such as `client_key`. */
  readonly clientIdParam?: string
  /** How the token request is sent. Default `form`, as OAuth says; a few providers want JSON. */
  readonly tokenFormat?: 'form' | 'json'
  /** Extra headers for the token request, such as an API version. */
  readonly tokenHeaders?: Readonly<Record<string, string>>
  /** Ends a token at a provider that does not follow RFC 7009. */
  readonly revokeToken?: (input: RevokeInput) => Promise<void>
  /** Makes the client secret, for providers that need a fresh signed one, such as Apple. */
  readonly getClientSecret?: () => Promise<string>
}
