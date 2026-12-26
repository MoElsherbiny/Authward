import { type AuthContext, type PublicUser, toPublicRecord, type User } from '@authward/core'
import type { OidcUser } from './claims'
import type { OidcClientRow } from './rows'
import type { OidcClaimsBuilder, OidcGrantInfo, ResolvedOidc } from './types'

/** Claims the provider sets itself, which a callback may not replace. */
const RESERVED = new Set([
  ...['iss', 'sub', 'aud', 'iat', 'exp', 'nbf', 'jti'],
  ...['azp', 'nonce', 'auth_time', 'at_hash', 'c_hash', 'acr', 'amr', 'sid'],
  ...['client_id', 'scope', 'token_use', 'grant_id', 'cnf', 'act', 'events', 'active'],
])

/** What the callbacks are told, with the fields of the user that are never shown left out. */
export function grantInfo(
  context: AuthContext,
  user: OidcUser,
  client: Pick<OidcClientRow, 'clientId' | 'name'>,
  scopes: readonly string[],
  resource: string | null,
): OidcGrantInfo {
  const model = context.schema.user
  const shown = model ? toPublicRecord(model, user as unknown as User) : { id: user.id }
  return {
    user: shown as unknown as PublicUser,
    client: { clientId: client.clientId, name: client.name },
    scopes,
    resource,
  }
}

/** Whether the app's `authorize` callback lets this user use this client. */
export async function mayUse(settings: ResolvedOidc, info: OidcGrantInfo): Promise<boolean> {
  return settings.authorize ? (await settings.authorize(info)) === true : true
}

/** The claims a callback adds, without the names the provider sets itself. */
export async function extraClaims(
  build: OidcClaimsBuilder | undefined,
  info: OidcGrantInfo,
): Promise<Record<string, unknown>> {
  if (!build) return {}
  const claims = Object.entries(await build(info))
  return Object.fromEntries(claims.filter(([name]) => !RESERVED.has(name)))
}
