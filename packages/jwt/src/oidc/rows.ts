import type { JSONWebKeySet } from 'jose'
import type { JwtAlgorithm } from '../types'
import type { OidcClientOrigin } from './types'

/** One client: stored, or read from its metadata document. A public client has no secret. */
export type OidcClientRow = {
  readonly id: string
  readonly clientId: string
  readonly name: string
  readonly secretHash: string | null
  readonly previousSecretHash?: string | null
  readonly previousSecretExpiresAt?: Date | null
  /** Public keys of a client that signs in with `private_key_jwt`. */
  readonly jwks?: JSONWebKeySet | null
  readonly redirectURIs: readonly string[]
  readonly postLogoutRedirectURIs?: readonly string[] | null
  readonly backchannelLogoutURI?: string | null
  readonly idTokenAlgorithm?: JwtAlgorithm | null
  readonly scopes: readonly string[]
  readonly introspects?: readonly string[] | null
  readonly skipConsent: boolean
  readonly origin: OidcClientOrigin
  readonly disabled: boolean
  readonly expiresAt?: Date | null
  readonly createdAt: Date
}

/** A stored copy of a Client ID Metadata Document. */
export type ClientDocumentRow = {
  readonly id: string
  readonly clientId: string
  readonly name: string
  readonly redirectURIs: readonly string[]
  readonly scopes: readonly string[]
  readonly jwks: JSONWebKeySet | null
  readonly expiresAt: Date
  readonly createdAt: Date
}

/** A consent request waiting for the user, or an authorization code. */
export type AuthorizationRow = {
  readonly id: string
  readonly kind: 'consent' | 'code'
  readonly status: 'pending' | 'used' | 'replayed'
  readonly grantId: string
  readonly clientId: string
  readonly userId: string
  readonly sessionId: string
  readonly redirectURI: string
  readonly scopes: readonly string[]
  readonly codeChallenge: string
  readonly resource: string | null
  readonly nonce: string | null
  readonly state: string | null
  readonly dpopKey: string | null
  readonly authTime: Date
  readonly expiresAt: Date
}

/** One sign-in to an app, with the hash of its current refresh token, if it has one. */
export type GrantRow = {
  readonly id: string
  readonly grantId: string
  readonly tokenHash: string | null
  readonly clientId: string
  readonly userId: string
  readonly sessionId: string
  readonly scopes: readonly string[]
  readonly resource: string | null
  readonly dpopKey: string | null
  readonly authTime: Date
  readonly status: 'active' | 'revoked'
  readonly refreshExpiresAt: Date | null
  readonly loggedOutAt: Date | null
  readonly expiresAt: Date
}

/** What a user agreed to share with one client, for one API. */
export type ConsentRow = {
  readonly id: string
  readonly userId: string
  readonly clientId: string
  readonly resource: string
  readonly scopes: readonly string[]
  readonly revision: number
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** How a session was signed in to. */
export type SignInRow = {
  readonly id: string
  readonly sessionId: string
  readonly methods: readonly string[]
  readonly multiFactor: boolean
}
