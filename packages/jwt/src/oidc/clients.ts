import { type AuthContext, bytesToBase64Url, hashToken, randomBytes } from '@authward/core'
import { documentClient, isDocumentId } from './client-documents'
import type { OidcClientRow } from './rows'
import { AUTHORIZATIONS, CLIENTS, CONSENTS, GRANTS } from './schema'
import type { PublicOidcClient, ResolvedOidc } from './types'

const ID_PREFIX = 'agoc_'
const SECRET_PREFIX = 'agos_'

/** A new client id: a prefix and 128 random bits. */
export function newOidcClientId(): string {
  return `${ID_PREFIX}${bytesToBase64Url(randomBytes(16))}`
}

/** A new client secret and its hash: a prefix and 256 random bits. */
export async function newOidcSecret(): Promise<{ secret: string; hash: string }> {
  const secret = `${SECRET_PREFIX}${bytesToBase64Url(randomBytes(32))}`
  return { secret, hash: await hashToken(secret) }
}

/** Whether the client can prove who it is, with a secret or a key of its own. */
export function isConfidential(client: OidcClientRow): boolean {
  return client.secretHash !== null || Boolean(client.jwks)
}

/** A client as your server sees it, without its secret's hash. */
export function toPublicOidcClient(row: OidcClientRow): PublicOidcClient {
  return {
    clientId: row.clientId,
    name: row.name,
    type: isConfidential(row) ? 'confidential' : 'public',
    redirectURIs: row.redirectURIs,
    postLogoutRedirectURIs: row.postLogoutRedirectURIs ?? [],
    backchannelLogoutURI: row.backchannelLogoutURI ?? null,
    idTokenAlgorithm: row.idTokenAlgorithm ?? null,
    jwks: row.jwks ?? null,
    scopes: row.scopes,
    introspects: row.introspects ?? [],
    skipConsent: row.skipConsent,
    origin: row.origin,
    disabled: row.disabled,
    createdAt: row.createdAt,
  }
}

/** The enabled client with this id, stored or named by its metadata document, or `null`. */
export async function findOidcClient(
  context: AuthContext,
  settings: ResolvedOidc,
  clientId: string,
): Promise<OidcClientRow | null> {
  if (isDocumentId(clientId)) return documentClient(context, settings, clientId)
  if (clientId.length === 0 || clientId.length > 128) return null
  const row = await context.store.findOne<OidcClientRow>(CLIENTS, [
    { field: 'clientId', value: clientId },
  ])
  if (!row || row.disabled) return null
  return row.expiresAt && row.expiresAt <= context.now() ? null : row
}

/** Ends everything a client was given: codes, open consent requests, consents and grants. */
export async function cutOff(context: AuthContext, clientId: string): Promise<void> {
  const where = [{ field: 'clientId', value: clientId }]
  await context.store.deleteMany(AUTHORIZATIONS, where)
  await context.store.deleteMany(CONSENTS, where)
  await context.store.updateMany(GRANTS, where, { status: 'revoked' })
}
