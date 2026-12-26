import { type AuthContext, bytesToBase64Url } from '@authward/core'
import { SignJWT } from 'jose'
import { signingKey } from '../keys'
import { issuerOf } from '../settings'
import { signToken } from '../token'
import { extraClaims, grantInfo } from './access'
import { type OidcUser, scopeClaims } from './claims'
import type { Provider } from './provider'
import type { OidcClientRow } from './rows'
import { signInClaims } from './sign-ins'

/** What a token response is built from. */
export interface TokenGrant {
  readonly user: OidcUser
  readonly client: OidcClientRow
  readonly scopes: readonly string[]
  /** The API the access token is for (RFC 8707), or `null`. */
  readonly resource: string | null
  readonly grantId: string
  readonly sessionId: string
  readonly authTime: Date
  readonly nonce: string | null
  /** The key the access token is bound to (DPoP), or `null` for a Bearer token. */
  readonly dpopKey: string | null
}

/** The fields of a token response (RFC 6749 §5.1). */
export interface TokenResponseBody {
  readonly access_token: string
  readonly token_type: 'Bearer' | 'DPoP'
  readonly expires_in: number
  readonly scope: string
  readonly id_token?: string
}

const seconds = (date: Date): number => Math.floor(date.getTime() / 1000)

/** The left half of a SHA-256 hash, base64url: the `at_hash` claim. */
async function halfHash(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return bytesToBase64Url(new Uint8Array(digest).slice(0, 16))
}

/** An ID token for the client: `aud` is the client id and `nonce` is echoed back. */
async function signIdToken(
  context: AuthContext,
  provider: Provider,
  grant: TokenGrant,
  signIn: Awaited<ReturnType<typeof signInClaims>>,
  accessToken: string,
): Promise<string> {
  const { jwt, settings } = provider
  const { user, client, scopes, resource } = grant
  const key = await signingKey(context, jwt, client.idTokenAlgorithm ?? jwt.algorithm)
  const now = seconds(context.now())
  const info = grantInfo(context, user, client, scopes, resource)
  return new SignJWT({
    ...(await extraClaims(settings.getIdTokenClaims, info)),
    ...scopeClaims(user, scopes),
    ...signIn,
    auth_time: seconds(grant.authTime),
    azp: client.clientId,
    sid: grant.sessionId,
    at_hash: await halfHash(accessToken),
    ...(grant.nonce ? { nonce: grant.nonce } : {}),
  })
    .setProtectedHeader({ alg: key.alg, kid: key.kid, typ: 'JWT' })
    .setIssuer(issuerOf(jwt, context))
    .setAudience(client.clientId)
    .setSubject(user.id)
    .setIssuedAt(now)
    .setExpirationTime(now + settings.idTokenExpiresIn)
    .sign(key.key)
}

/** Signs the access token, and an ID token when `openid` was granted. */
export async function signTokens(
  context: AuthContext,
  provider: Provider,
  grant: TokenGrant,
): Promise<TokenResponseBody> {
  const { jwt, settings } = provider
  const { user, client, scopes, resource, dpopKey } = grant
  const scope = scopes.join(' ')
  const signIn = await signInClaims(context, grant.sessionId)
  const info = grantInfo(context, user, client, scopes, resource)
  const accessToken = await signToken(context, jwt, {
    subject: user.id,
    claims: {
      ...(await extraClaims(settings.getAccessTokenClaims, info)),
      client_id: client.clientId,
      scope,
      token_use: 'oidc',
      grant_id: grant.grantId,
      auth_time: seconds(grant.authTime),
      ...(signIn.acr ? { acr: signIn.acr } : {}),
      ...(dpopKey ? { cnf: { jkt: dpopKey } } : {}),
    },
    expiresIn: settings.accessTokenExpiresIn,
    resource,
    typ: 'at+jwt',
  })
  return {
    access_token: accessToken,
    token_type: dpopKey ? 'DPoP' : 'Bearer',
    expires_in: settings.accessTokenExpiresIn,
    scope,
    ...(scopes.includes('openid')
      ? { id_token: await signIdToken(context, provider, grant, signIn, accessToken) }
      : {}),
  }
}
