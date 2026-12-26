/** Settings for OAuth 2.0 client credentials: machine-to-machine access tokens. */
export interface ClientCredentialsOptions {
  /** Every scope a client may hold. Default none. */
  readonly scopes?: readonly string[]
  /**
   * The APIs a client may ask a token for with `resource` (RFC 8707). A client can use only
   * the ones it is given. Each is an `https` URL, or `http` on localhost.
   */
  readonly resources?: readonly string[]
  /** How long an access token lasts, in seconds. Default 5 minutes, never past the JWT `expiresIn`. */
  readonly expiresIn?: number
  /** How many clients may exist. Default 100. */
  readonly maximumClients?: number
}

/** The settings after defaults and checks. */
export interface ResolvedClientCredentials {
  readonly scopes: ReadonlySet<string>
  /** Normalised URL to the URL as configured, which goes into `aud`. */
  readonly resources: ReadonlyMap<string, string>
  readonly expiresIn: number
  readonly maximumClients: number
}

/** One stored client. Only the SHA-256 hash of its secret is kept. */
export type OAuthClientRow = {
  readonly id: string
  readonly name: string
  readonly clientId: string
  readonly secretHash: string
  readonly previousSecretHash: string | null
  readonly previousSecretExpiresAt: Date | null
  readonly scopes: string[] | null
  readonly resources: string[] | null
  readonly disabled: boolean
  readonly expiresAt: Date | null
  readonly lastUsedAt: Date | null
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A client as it is shown: never its secret or the secret's hash. */
export interface PublicOAuthClient {
  readonly clientId: string
  readonly name: string
  readonly scopes: string[]
  /** The APIs it may ask a token for. */
  readonly resources: string[]
  readonly disabled: boolean
  readonly expiresAt: Date | null
  readonly lastUsedAt: Date | null
  readonly createdAt: Date
}

/** A new client, with its secret. The secret is shown here once and never again. */
export interface CreatedOAuthClient {
  readonly client: PublicOAuthClient
  readonly clientSecret: string
}
