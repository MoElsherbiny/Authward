import type { AuthContext } from '@authward/core'
import { findClient, usable } from '../clients/service'
import { findResource } from '../resources'
import { audienceOf, issuerOf } from '../settings'
import { verifyToken } from '../token'
import type { JwtClaims } from '../types'
import { activeUser } from './claims'
import { hasConsent } from './consents'
import { canRefresh, findRefreshGrant, liveGrant } from './grants'
import type { Provider } from './provider'
import type { OidcClientRow } from './rows'

/** The claims every access token of the provider has. */
export type AccessClaims = JwtClaims & { readonly client_id: string; readonly scope: string }

const INACTIVE = { active: false } as const

function asAccess(claims: JwtClaims | null, use: 'oidc' | 'client'): AccessClaims | null {
  if (claims?.token_use !== use) return null
  if (typeof claims.client_id !== 'string' || typeof claims.scope !== 'string') return null
  return claims as AccessClaims
}

/** Every audience this server signs tokens for. */
function audiences({ jwt, settings, machines }: Provider, context: AuthContext): string[] {
  const issuer = issuerOf(jwt, context)
  const own = [issuer, ...[audienceOf(jwt, issuer)].flat()]
  return [
    ...new Set([...own, ...settings.resources.values(), ...(machines?.resources.values() ?? [])]),
  ]
}

/** The claims of an access token this server signed, for any API, live or not. */
export async function readOwnToken(
  context: AuthContext,
  provider: Provider,
  token: string,
): Promise<AccessClaims | null> {
  const options = { typ: 'at+jwt', audience: audiences(provider, context) } as const
  return asAccess(await verifyToken(context, provider.jwt, token, options), 'oidc')
}

/** Whether the sign-in behind a token stands: not revoked, still agreed to, user still active. */
async function stands(context: AuthContext, claims: AccessClaims): Promise<boolean> {
  const grant = await liveGrant(context, claims.grant_id)
  if (!grant || !(await activeUser(context, claims.sub))) return false
  return hasConsent(context, grant, claims.scope.split(' '))
}

/**
 * The claims of an access token for this server itself, while its user can still sign in and
 * still lets the client in. A user who revokes an app cuts off its tokens at once here.
 */
export async function liveAccessToken(
  context: AuthContext,
  provider: Provider,
  token: string,
): Promise<AccessClaims | null> {
  const claims = asAccess(
    await verifyToken(context, provider.jwt, token, {
      typ: 'at+jwt',
      audience: issuerOf(provider.jwt, context),
    }),
    'oidc',
  )
  return claims && (await stands(context, claims)) ? claims : null
}

/** Whether the client runs the API a token is for. */
function runsApi(client: OidcClientRow, claims: AccessClaims): boolean {
  const own = new Map((client.introspects ?? []).map((uri) => [new URL(uri).href, uri]))
  return [claims.aud].flat().some((aud) => findResource(own, aud) !== null)
}

/** An active answer (RFC 7662 section 2.2): the claims, and how the token is presented. */
const active = (claims: AccessClaims) => ({
  ...claims,
  active: true,
  token_type: claims.cnf ? 'DPoP' : 'Bearer',
})

/** A machine client's token, for the client that runs the API it is for. */
async function machineToken(
  context: AuthContext,
  provider: Provider,
  token: string,
  client: OidcClientRow,
) {
  if (!provider.machines) return null
  const options = { typ: 'client+jwt', audience: audiences(provider, context) } as const
  const claims = asAccess(await verifyToken(context, provider.jwt, token, options), 'client')
  if (!claims || !runsApi(client, claims)) return null
  const machine = await findClient(context, claims.client_id)
  return machine && usable(context, machine) ? active(claims) : null
}

/** A refresh token of this client that would still be honoured: same checks as a refresh. */
async function refreshToken(context: AuthContext, token: string, client: OidcClientRow) {
  const found = await findRefreshGrant(context, token)
  if (!found?.current || found.grant.clientId !== client.clientId) return null
  const { grant } = found
  if (!canRefresh(context, grant) || !(await activeUser(context, grant.userId))) return null
  if (!(await hasConsent(context, grant, grant.scopes))) return null
  return {
    active: true,
    client_id: grant.clientId,
    sub: grant.userId,
    scope: grant.scopes.join(' '),
    exp: Math.floor((grant.refreshExpiresAt?.getTime() ?? 0) / 1000),
  }
}

/**
 * What a client may know about a token. Anything it may not know about looks the same as a
 * token that never was.
 */
export async function introspect(
  context: AuthContext,
  provider: Provider,
  token: string,
  client: OidcClientRow,
): Promise<Record<string, unknown>> {
  const claims = await readOwnToken(context, provider, token)
  if (claims) {
    const allowed = claims.client_id === client.clientId || runsApi(client, claims)
    return allowed && (await stands(context, claims)) ? active(claims) : INACTIVE
  }
  return (
    (await refreshToken(context, token, client)) ??
    (await machineToken(context, provider, token, client)) ??
    INACTIVE
  )
}
