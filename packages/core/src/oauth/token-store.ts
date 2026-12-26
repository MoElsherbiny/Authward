import { seal } from '../crypto/sealed'
import type { Account } from '../domain/models'
import type { AuthContext } from '../services/context'
import { openColumn, type SealedColumn } from '../storage/sealed-column'
import type { OAuthTokens } from './types'

const PURPOSE = 'oauth-tokens'
const column = (field: string): SealedColumn => ({ model: 'account', field, purpose: PURPOSE })

const ACCESS = column('accessToken')
const REFRESH = column('refreshToken')
const ID = column('idToken')

/** The account columns that hold sealed provider tokens. */
export const TOKEN_COLUMNS: readonly SealedColumn[] = [ACCESS, REFRESH, ID]

type AccountRow = Account & Record<string, unknown>

/** The token columns of an account with no tokens yet. */
const EMPTY = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
  scope: null,
}

/**
 * The account columns for a set of tokens. Tokens are encrypted with AES-GCM under a
 * key derived from the secret, so a copy of the account table cannot call provider APIs.
 * Only what the provider sent is changed: an answer without a new refresh token, scope or
 * access token keeps the stored one.
 */
export async function tokenColumns(
  context: AuthContext,
  tokens: OAuthTokens,
): Promise<Record<string, unknown>> {
  const columns: Record<string, unknown> = {}
  if (tokens.accessToken) {
    columns.accessToken = await seal(context, PURPOSE, tokens.accessToken)
    columns.accessTokenExpiresAt = tokens.accessTokenExpiresAt ?? null
  }
  if (tokens.scopes.length > 0) columns.scope = tokens.scopes.join(',')
  if (tokens.refreshToken) {
    columns.refreshToken = await seal(context, PURPOSE, tokens.refreshToken)
    columns.refreshTokenExpiresAt = tokens.refreshTokenExpiresAt ?? null
  }
  if (tokens.idToken) columns.idToken = await seal(context, PURPOSE, tokens.idToken)
  return columns
}

/** The token columns of a new account row, with `null` for what the provider did not send. */
export async function newTokenColumns(
  context: AuthContext,
  tokens: OAuthTokens,
): Promise<Record<string, unknown>> {
  return { ...EMPTY, ...(await tokenColumns(context, tokens)) }
}

/** The scopes stored on an account. */
export function storedScopes(account: Pick<Account, 'scope'>): string[] {
  return account.scope ? account.scope.split(',').filter(Boolean) : []
}

/**
 * Whether a sign-in brought a token that may do less than the stored one, for example a plain
 * sign-in after the user also allowed calendar access. The stored tokens then stay.
 */
export function isNarrower(account: AccountRow, tokens: OAuthTokens): boolean {
  const stored = storedScopes(account)
  return (
    account.accessToken !== null &&
    tokens.scopes.length > 0 &&
    tokens.scopes.length < stored.length &&
    tokens.scopes.every((scope) => stored.includes(scope))
  )
}

/** The decrypted tokens of an account. A token that fails to decrypt reads as missing. */
export interface StoredTokens {
  readonly accessToken: string | null
  readonly refreshToken: string | null
  readonly idToken: string | null
}

/** Decrypts an account's tokens, moving any that a retired secret sealed to the current one. */
export async function readTokens(context: AuthContext, account: AccountRow): Promise<StoredTokens> {
  return {
    accessToken: await openColumn(context, ACCESS, account),
    refreshToken: await openColumn(context, REFRESH, account),
    idToken: await openColumn(context, ID, account),
  }
}
