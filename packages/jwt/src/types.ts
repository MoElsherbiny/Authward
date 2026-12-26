import type { SessionData } from '@authward/core'
import type { ClientCredentialsOptions } from './clients/types'
import type { OidcProviderOptions } from './oidc/types'

export type { JwtTokenType } from './verify'

/** The signing algorithms Authward offers. ES256 is the default. */
export type JwtAlgorithm = 'ES256' | 'EdDSA' | 'RS256'

/** Extra claims for a token, built from the signed-in user and session. */
export type JwtPayloadBuilder = (
  data: SessionData,
) => Record<string, unknown> | Promise<Record<string, unknown>>

/** Settings for the `jwt` plugin. All times are in seconds. */
export interface JwtOptions {
  /**
   * The `iss` claim. Default the app's `baseURL`, with the auth path added (such as
   * `https://example.com/api/auth`) when `oidcProvider` is on.
   */
  readonly issuer?: string
  /** The `aud` claim. Default the issuer. */
  readonly audience?: string | readonly string[]
  /** How long a token lasts. Default 15 minutes, at most 1 day. */
  readonly expiresIn?: number
  /** The signing algorithm. Default `ES256`. */
  readonly algorithm?: JwtAlgorithm
  /** How often a new signing key is made. Default 30 days. */
  readonly rotateEvery?: number
  /**
   * How long a retired key stays in the JWKS, so tokens it signed still verify.
   * Default 1 day, and never less than `expiresIn` or the provider's `idTokenExpiresIn`.
   */
  readonly gracePeriod?: number
  /**
   * Extra claims. Default `email`, `email_verified` and `name`. `iss`, `aud`, `sub`,
   * `iat`, `exp`, `nbf` and `jti` are always set by Authward and can't be replaced.
   */
  readonly definePayload?: JwtPayloadBuilder
  /**
   * Turns on OAuth 2.0 client credentials: `POST /oauth2/token` gives machine clients a
   * short-lived JWT signed with these keys, and server-only routes manage the clients.
   */
  readonly clientCredentials?: ClientCredentialsOptions
  /**
   * Turns this app into an OpenID Connect provider: other apps send users to
   * `GET /oidc/authorize` and get an ID token and access token signed with these keys.
   */
  readonly oidcProvider?: OidcProviderOptions
}

/** The settings after defaults and checks. */
export interface ResolvedJwt {
  readonly issuer: string | undefined
  /** Whether this app is an OpenID Connect provider. */
  readonly isProvider: boolean
  readonly audience: string | readonly string[] | undefined
  readonly expiresIn: number
  readonly algorithm: JwtAlgorithm
  readonly rotateEvery: number
  readonly gracePeriod: number
  readonly definePayload: JwtPayloadBuilder
}

/** One stored key pair. The private key is sealed with the app secret. */
export type JwksRow = {
  readonly id: string
  readonly alg: JwtAlgorithm
  readonly publicKey: string
  readonly privateKey: string
  readonly createdAt: Date
  /** When it starts signing. It is published before that, so caches learn it in time. */
  readonly activeAt: Date
  /** When it stops signing. */
  readonly expiresAt: Date
}

/** A public key as the JWKS endpoint publishes it. */
export interface PublicJwk {
  readonly kty: string
  readonly kid: string
  readonly alg: JwtAlgorithm
  readonly use: 'sig'
  readonly [member: string]: unknown
}

/** The claims of a verified token. */
export interface JwtClaims {
  readonly iss: string
  readonly sub: string
  readonly aud: string | string[]
  readonly iat: number
  readonly exp: number
  readonly jti: string
  readonly [claim: string]: unknown
}
