import {
  type AuthContext,
  bytesToBase64Url,
  type EndpointContext,
  hashToken,
  randomBytes,
} from '@authward/core'
import { eq } from '../shared/endpoint-types'
import { organizationExists } from '../sso/rows'
import { scimProblem } from './protocol'
import type { ScimToken, ScimTokenRow } from './types'

/** The token table. */
export const TOKEN_MODEL = 'scimToken'
const PREFIX = 'scim_'
const TOKEN_BYTES = 32
const MAX_TOKEN_LENGTH = 128

type Row = Record<string, unknown>

/** A new token and what is stored for it. The token itself is never stored. */
export async function newToken(): Promise<{ token: string; tokenHash: string; start: string }> {
  const token = `${PREFIX}${bytesToBase64Url(randomBytes(TOKEN_BYTES))}`
  return { token, tokenHash: await hashToken(token), start: token.slice(0, PREFIX.length + 4) }
}

/** A token without its hash. */
export function publicToken(row: ScimTokenRow): ScimToken {
  const { tokenHash: _hash, ...rest } = row
  return rest
}

/** An organization's tokens, newest first. */
export function tokensOf(context: AuthContext, organizationId: string): Promise<ScimTokenRow[]> {
  return context.store.findMany<ScimTokenRow & Row>(TOKEN_MODEL, {
    where: eq({ organizationId }),
    sortBy: { field: 'createdAt', direction: 'desc' },
    limit: 100,
  })
}

const unauthorized = () =>
  scimProblem('SCIM_UNAUTHORIZED', 'A valid SCIM bearer token is required.')

/**
 * The token in the `Authorization: Bearer` header. Unknown, expired and malformed tokens
 * get the same answer, so a caller learns nothing about which tokens exist.
 * @throws AuthwardError SCIM_UNAUTHORIZED
 */
export async function authenticate(ctx: EndpointContext): Promise<ScimTokenRow> {
  const header = ctx.headers.get('authorization') ?? ''
  const match = /^Bearer[ ]+([A-Za-z0-9_-]+)$/i.exec(header.trim())
  const token = match?.[1]
  if (!token?.startsWith(PREFIX) || token.length > MAX_TOKEN_LENGTH) throw unauthorized()
  const row = await ctx.context.store.findOne<ScimTokenRow & Row>(
    TOKEN_MODEL,
    eq({ tokenHash: await hashToken(token) }),
  )
  const now = ctx.context.now()
  if (!row || new Date(row.expiresAt).getTime() <= now.getTime()) throw unauthorized()
  if (!(await organizationExists(ctx.context, row.organizationId))) throw unauthorized()
  await ctx.context.store.update(TOKEN_MODEL, eq({ id: row.id }), { lastUsedAt: now })
  return row
}
