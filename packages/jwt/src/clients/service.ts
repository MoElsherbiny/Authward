import {
  type AuthContext,
  AuthwardError,
  bytesToBase64Url,
  hashToken,
  randomBytes,
} from '@authward/core'
import { secretMatches } from '../secrets'
import type { OAuthClientRow, PublicOAuthClient } from './types'

/** The table name. */
export const CLIENT_MODEL = 'oauthClient'
const ID_PREFIX = 'agc_'
const SECRET_PREFIX = 'ags_'

/** A new public client id: a prefix and 128 random bits. */
export function newClientId(): string {
  return `${ID_PREFIX}${bytesToBase64Url(randomBytes(16))}`
}

/** A new secret and its hash: a prefix and 256 random bits. */
export async function newSecret(): Promise<{ secret: string; hash: string }> {
  const secret = `${SECRET_PREFIX}${bytesToBase64Url(randomBytes(32))}`
  return { secret, hash: await hashToken(secret) }
}

/** A client as it is shown, without its secret's hash. */
export function toPublicClient(row: OAuthClientRow): PublicOAuthClient {
  return {
    clientId: row.clientId,
    name: row.name,
    scopes: row.scopes ?? [],
    resources: row.resources ?? [],
    disabled: row.disabled,
    expiresAt: row.expiresAt,
    lastUsedAt: row.lastUsedAt,
    createdAt: row.createdAt,
  }
}

/** The client with this id, or `null`. */
export function findClient(context: AuthContext, clientId: string): Promise<OAuthClientRow | null> {
  return context.store.findOne<OAuthClientRow>(CLIENT_MODEL, [
    { field: 'clientId', value: clientId },
  ])
}

/**
 * The client with this id.
 * @throws AuthwardError NOT_FOUND
 */
export async function requireClient(
  context: AuthContext,
  clientId: string,
): Promise<OAuthClientRow> {
  const row = await findClient(context, clientId)
  if (!row) throw new AuthwardError('NOT_FOUND', { message: 'No client has this id.' })
  return row
}

/** Whether the client is neither turned off nor past its end date. */
export function usable(context: AuthContext, row: OAuthClientRow): boolean {
  if (row.disabled) return false
  return row.expiresAt === null || row.expiresAt.getTime() > context.now().getTime()
}

/**
 * The client when the id and secret match a usable client, or `null`. Unknown ids,
 * wrong secrets, disabled and expired clients all look the same, and take the same time.
 */
export async function authenticateClient(
  context: AuthContext,
  clientId: string,
  secret: string,
): Promise<OAuthClientRow | null> {
  const row = await findClient(context, clientId)
  const matches = await secretMatches(row, secret, context.now())
  return row && matches && usable(context, row) ? row : null
}
