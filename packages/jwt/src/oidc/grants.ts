import { type AuthContext, hashToken } from '@authward/core'
import { newOpaque } from './authorizations'
import type { AuthorizationRow, GrantRow, OidcClientRow } from './rows'
import { GRANTS } from './schema'
import type { ResolvedOidc } from './types'

/** A refresh token is two secrets: one that finds its family, and one that changes each time. */
const makeToken = (handle: string): string => `${handle}.${newOpaque()}`
const handleOf = (token: string): string => token.split('.')[0] ?? ''

/** Ends one sign-in: its refresh token, and its access tokens wherever this server is asked. */
export async function revokeGrant(context: AuthContext, grantId: string): Promise<void> {
  await context.store.updateMany(GRANTS, [{ field: 'grantId', value: grantId }], {
    status: 'revoked',
  })
}

/** The live sign-in with this id, or `null` once it was revoked. */
export async function liveGrant(context: AuthContext, grantId: unknown): Promise<GrantRow | null> {
  if (typeof grantId !== 'string') return null
  return context.store.findOne<GrantRow>(GRANTS, [
    { field: 'grantId', value: grantId },
    { field: 'status', value: 'active' },
  ])
}

/** When the row stops mattering: refresh, access tokens and logout notices are all over. */
function endsAt(
  context: AuthContext,
  settings: ResolvedOidc,
  client: OidcClientRow,
  refreshEnds: Date | null,
): Date {
  const now = context.now().getTime()
  const { maxLifetime } = context.resolved.session
  const session = client.backchannelLogoutURI ? now + maxLifetime * 1000 : 0
  const access = now + settings.accessTokenExpiresIn * 1000
  return new Date(Math.max(access, session, refreshEnds ? refreshEnds.getTime() : 0))
}

/** Stores the sign-in a code stands for, with a refresh token when it may have one. */
export async function openGrant(
  context: AuthContext,
  settings: ResolvedOidc,
  client: OidcClientRow,
  row: AuthorizationRow,
  scopes: readonly string[],
  dpopKey: string | null,
): Promise<string | null> {
  const token = scopes.includes('offline_access') ? makeToken(newOpaque()) : null
  const refreshEnds = token
    ? new Date(context.now().getTime() + settings.refreshTokenExpiresIn * 1000)
    : null
  await context.store.create(GRANTS, {
    grantId: row.grantId,
    handleHash: await hashToken(token ? handleOf(token) : newOpaque()),
    tokenHash: token ? await hashToken(token) : null,
    clientId: row.clientId,
    userId: row.userId,
    sessionId: row.sessionId,
    scopes,
    resource: row.resource,
    dpopKey,
    authTime: row.authTime,
    status: 'active',
    refreshExpiresAt: refreshEnds,
    loggedOutAt: null,
    expiresAt: endsAt(context, settings, client, refreshEnds),
  })
  return token
}

/** The family of a refresh token, current or used, and whether this is its current token. */
export async function findRefreshGrant(
  context: AuthContext,
  token: string,
): Promise<{ readonly grant: GrantRow; readonly current: boolean } | null> {
  if (token.length > 128 || !token.includes('.')) return null
  const grant = await context.store.findOne<GrantRow>(GRANTS, [
    { field: 'handleHash', value: await hashToken(handleOf(token)) },
  ])
  if (!grant?.tokenHash) return null
  return { grant, current: grant.tokenHash === (await hashToken(token)) }
}

/** Whether the family may still be refreshed. */
export function canRefresh(context: AuthContext, grant: GrantRow): boolean {
  if (grant.status !== 'active' || !grant.refreshExpiresAt) return false
  return grant.refreshExpiresAt > context.now()
}

/**
 * Swaps the refresh token for a new one, in one step in the database. When two requests bring
 * the same token, one wins and the other gets `null`.
 */
export async function rotateToken(
  context: AuthContext,
  grant: GrantRow,
  token: string,
): Promise<string | null> {
  const next = makeToken(handleOf(token))
  const changed = await context.store.updateMany(
    GRANTS,
    [
      { field: 'id', value: grant.id },
      { field: 'status', value: 'active' },
      { field: 'tokenHash', value: await hashToken(token) },
    ],
    { tokenHash: await hashToken(next) },
  )
  return changed === 1 ? next : null
}
