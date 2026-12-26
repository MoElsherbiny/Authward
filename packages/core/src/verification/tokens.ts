import { bytesToBase64Url } from '../crypto/encoding'
import { randomBytes } from '../crypto/random'
import type { Verification } from '../domain/models'
import type { AuthContext } from '../services/context'
import { hashToken } from '../session/token'

/** What a single-use token is for. Plugins can add their own purposes. */
export type TokenPurpose =
  'verify-email' | 'change-email' | 'reset-password' | 'delete-user' | (string & {})

const TOKEN_BYTES = 32

const identifierFor = (purpose: TokenPurpose, subject: string): string => `${purpose}:${subject}`

/**
 * Issues a single-use token for one purpose and subject, such as a user id. Only a
 * SHA-256 hash is stored, and earlier tokens for the same purpose and subject are deleted,
 * so only the newest link works.
 * @param expiresIn seconds until the token stops working
 * @param keep how many earlier tokens go on working, so a stranger who keeps asking for new
 * links can't make the one just sent useless. Default 0
 * @returns the raw token to send to the user
 */
export async function issueToken(
  context: AuthContext,
  purpose: TokenPurpose,
  subject: string,
  expiresIn: number,
  keep = 0,
): Promise<string> {
  const identifier = identifierFor(purpose, subject)
  const token = bytesToBase64Url(randomBytes(TOKEN_BYTES))
  await dropEarlier(context, identifier, keep)
  await context.store.create('verification', {
    identifier,
    valueHash: await hashToken(token),
    expiresAt: new Date(context.now().getTime() + expiresIn * 1000),
  })
  return token
}

async function dropEarlier(context: AuthContext, identifier: string, keep: number): Promise<void> {
  const where = [{ field: 'identifier', value: identifier }]
  if (keep === 0) {
    await context.store.deleteMany('verification', where)
    return
  }
  const rows = await context.store.findMany<{ id: string }>('verification', {
    where,
    sortBy: { field: 'createdAt', direction: 'desc' },
    limit: 100,
  })
  const old = rows.slice(keep).map((row) => row.id)
  if (old.length > 0)
    await context.store.deleteMany('verification', [{ field: 'id', operator: 'in', value: old }])
}

async function findToken(context: AuthContext, purpose: TokenPurpose, token: string) {
  if (token.length === 0 || token.length > 256) return null
  const where = [{ field: 'valueHash', value: await hashToken(token) }]
  const row = await context.store.findOne<Verification & Record<string, unknown>>(
    'verification',
    where,
  )
  const prefix = `${purpose}:`
  if (!row?.identifier.startsWith(prefix)) return null
  const live = row.expiresAt.getTime() > context.now().getTime()
  return { where, live, subject: row.identifier.slice(prefix.length) }
}

/**
 * Uses up a token. The row is deleted before anything else, and only the request whose
 * delete removed it wins, so a token works once even when two requests race. A token
 * issued for another purpose is refused.
 * @returns the subject it was issued for, or `null` when it is unknown, used or expired
 */
export async function consumeToken(
  context: AuthContext,
  purpose: TokenPurpose,
  token: string,
): Promise<string | null> {
  const found = await findToken(context, purpose, token)
  if (!found) return null
  const deleted = await context.store.deleteMany('verification', found.where)
  return deleted > 0 && found.live ? found.subject : null
}

/**
 * Checks a token without using it up, for links that open a form first.
 * @returns the subject, or `null` when it is unknown or expired
 */
export async function peekToken(
  context: AuthContext,
  purpose: TokenPurpose,
  token: string,
): Promise<string | null> {
  const found = await findToken(context, purpose, token)
  return found?.live ? found.subject : null
}
