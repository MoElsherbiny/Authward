import { AuthwardError } from '../../domain/errors'
import type { Account } from '../../domain/models'
import { createEndpoint, type Endpoint, type EndpointContext } from '../../http/endpoint'
import { refreshTokens } from '../../oauth/client'
import { getProvider } from '../../oauth/flow'
import { readTokens, storedScopes, tokenColumns } from '../../oauth/token-store'
import { requireSession } from '../../session/current-session'
import type { DataStore } from '../../storage/data-store'
import { findUserAccount } from './accounts'
import { accountBody } from './schemas'

type AccountRow = Account & Record<string, unknown>

/** A provider access token, as `getAccessToken` and `refreshToken` answer it. */
export interface AccessTokenResult {
  readonly accessToken: string
  readonly accessTokenExpiresAt: Date | null
  readonly scopes: readonly string[]
  readonly idToken: string | null
}

/** Refresh this long before expiry, so the token does not run out mid-request. */
const EARLY_MS = 60_000

const byId = (id: string) => [{ field: 'id', value: id }]

/** Refreshes under way in this process, so two calls at once share one. */
const running = new WeakMap<DataStore, Map<string, Promise<AccountRow>>>()

function refresh(ctx: EndpointContext, account: AccountRow): Promise<AccountRow> {
  const { store } = ctx.context
  const jobs = running.get(store) ?? new Map<string, Promise<AccountRow>>()
  running.set(store, jobs)
  const current = jobs.get(account.id)
  if (current) return current
  const job = refreshNow(ctx, account).finally(() => jobs.delete(account.id))
  jobs.set(account.id, job)
  return job
}

/**
 * Many providers accept a refresh token once. When another server used it first, this one's
 * request fails or loses the write, and the tokens the other one stored are the good ones.
 */
async function refreshNow(ctx: EndpointContext, account: AccountRow): Promise<AccountRow> {
  const { context } = ctx
  // Read again: the row may be older than a refresh that just finished.
  const row = (await context.store.findOne<AccountRow>('account', byId(account.id))) ?? account
  if (row.accessToken !== account.accessToken && !expired(ctx, row)) return row
  const { refreshToken: stored } = await readTokens(context, row)
  if (!stored) throw new AuthwardError('TOKEN_REFRESH_FAILED')
  const sealed = (await context.store.findOne<AccountRow>('account', byId(row.id)))?.refreshToken
  const provider = getProvider(ctx, row.providerId)
  const winner = async (): Promise<AccountRow | null> => {
    const latest = await context.store.findOne<AccountRow>('account', byId(row.id))
    return latest && latest.refreshToken !== sealed && !expired(ctx, latest) ? latest : null
  }
  try {
    const { fetch } = context.resolved
    const tokens = await refreshTokens(provider, fetch, stored, context.now())
    const columns = await tokenColumns(context, tokens)
    const same = [...byId(row.id), { field: 'refreshToken', value: sealed }]
    if ((await context.store.updateMany('account', same, columns)) > 0)
      return (await context.store.findOne<AccountRow>('account', byId(row.id))) ?? row
    return (await winner()) ?? { ...row, ...columns }
  } catch (error) {
    const latest = await winner()
    if (latest) return latest
    throw error
  }
}

async function answer(ctx: EndpointContext, account: AccountRow): Promise<AccessTokenResult> {
  const tokens = await readTokens(ctx.context, account)
  if (!tokens.accessToken) throw new AuthwardError('ACCESS_TOKEN_NOT_FOUND')
  return {
    accessToken: tokens.accessToken,
    accessTokenExpiresAt: account.accessTokenExpiresAt,
    scopes: storedScopes(account),
    idToken: tokens.idToken,
  }
}

const expired = (ctx: EndpointContext, account: AccountRow): boolean =>
  account.accessTokenExpiresAt !== null &&
  account.accessTokenExpiresAt.getTime() - EARLY_MS <= ctx.context.now().getTime()

/**
 * `POST /get-access-token`: the signed-in user's access token for a provider, so your
 * server can call the provider's API. An expired or missing token is refreshed first.
 * @throws AuthwardError ACCOUNT_NOT_FOUND, ACCESS_TOKEN_NOT_FOUND or TOKEN_REFRESH_FAILED
 */
export const getAccessToken: Endpoint<
  '/get-access-token',
  'POST',
  typeof accountBody,
  undefined,
  AccessTokenResult,
  true
> = createEndpoint(
  '/get-access-token',
  { method: 'POST', body: accountBody, serverOnly: true },
  async (ctx): Promise<AccessTokenResult> => {
    const { user } = await requireSession(ctx)
    const account = await findUserAccount(ctx, user.id, ctx.body)
    const missing = !account.accessToken && account.refreshToken !== null
    return answer(ctx, missing || expired(ctx, account) ? await refresh(ctx, account) : account)
  },
)

/**
 * `POST /refresh-token`: gets a new access token from the provider now, even if the
 * current one is still valid.
 * @throws AuthwardError ACCOUNT_NOT_FOUND or TOKEN_REFRESH_FAILED
 */
export const refreshToken: Endpoint<
  '/refresh-token',
  'POST',
  typeof accountBody,
  undefined,
  AccessTokenResult,
  true
> = createEndpoint(
  '/refresh-token',
  { method: 'POST', body: accountBody, serverOnly: true },
  async (ctx): Promise<AccessTokenResult> => {
    const { user } = await requireSession(ctx)
    const account = await findUserAccount(ctx, user.id, ctx.body)
    return answer(ctx, await refresh(ctx, account))
  },
)
