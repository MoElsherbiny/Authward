import { notifyAccount } from '../../credentials/notify'
import { AuthwardError } from '../../domain/errors'
import type { Account } from '../../domain/models'
import { checkCallbackURL } from '../../http/callback-url'
import { createEndpoint, type Endpoint, type EndpointContext } from '../../http/endpoint'
import { getProvider, startOAuth } from '../../oauth/flow'
import { revokeGrants } from '../../oauth/revoke'
import { storedScopes } from '../../oauth/token-store'
import { requireSession } from '../../session/current-session'
import { confirmIdentity } from '../email-password/guards'
import { type AccountBody, linkSocialBody, unlinkAccountBody } from './schemas'
import type { SocialRedirect } from './sign-in-social'

type AccountRow = Account & Record<string, unknown>

/** One linked account, as `listAccounts` shows it. Tokens are never listed. */
export interface LinkedAccount {
  readonly id: string
  readonly providerId: string
  readonly accountId: string
  readonly scopes: readonly string[]
  readonly createdAt: Date
}

const toLinked = (row: AccountRow): LinkedAccount => ({
  id: row.id,
  providerId: row.providerId,
  accountId: row.accountId,
  scopes: storedScopes(row),
  createdAt: row.createdAt,
})

/**
 * Finds one of a user's accounts at a provider. With no `accountId`, the provider must
 * have exactly one account for the user.
 * @throws AuthwardError ACCOUNT_NOT_FOUND
 */
export async function findUserAccount(
  ctx: EndpointContext,
  userId: string,
  body: AccountBody,
): Promise<AccountRow> {
  const where = [
    { field: 'userId', value: userId },
    { field: 'providerId', value: body.providerId },
    ...(body.accountId ? [{ field: 'accountId', value: body.accountId }] : []),
  ]
  const rows = await ctx.context.store.findMany<AccountRow>('account', { where, limit: 2 })
  const [first] = rows
  if (!first || rows.length > 1) throw new AuthwardError('ACCOUNT_NOT_FOUND')
  return first
}

/**
 * `POST /link-social`: links another provider to the signed-in user. It answers the
 * provider URL. It needs the current password or a fresh session, because a linked provider
 * is a lasting way in. The callback adds the account when the provider's verified email
 * matches the user's, unless `accountLinking.allowDifferentEmails` is on.
 */
export const linkSocial: Endpoint<
  '/link-social',
  'POST',
  typeof linkSocialBody,
  undefined,
  SocialRedirect
> = createEndpoint(
  '/link-social',
  { method: 'POST', stepUp: true, body: linkSocialBody },
  async (ctx): Promise<SocialRedirect> => {
    const { user, session } = await requireSession(ctx)
    const { body } = ctx
    if (!ctx.context.resolved.accountLinking.enabled) throw new AuthwardError('FEATURE_DISABLED')
    await confirmIdentity(ctx, session, body.password)
    const provider = getProvider(ctx, body.provider)
    const url = await startOAuth(ctx, provider, {
      callbackURL: checkCallbackURL(ctx, body.callbackURL),
      errorCallbackURL: checkCallbackURL(ctx, body.errorCallbackURL),
      newUserCallbackURL: undefined,
      linkUserId: user.id,
      ...(body.scopes ? { scopes: body.scopes } : {}),
    })
    return { url, redirect: body.disableRedirect !== true }
  },
)

/** `GET /list-accounts`: the signed-in user's linked accounts, password included. */
export const listAccounts: Endpoint<
  '/list-accounts',
  'GET',
  undefined,
  undefined,
  LinkedAccount[]
> = createEndpoint('/list-accounts', { method: 'GET' }, async (ctx): Promise<LinkedAccount[]> => {
  const { user } = await requireSession(ctx)
  const rows = await ctx.context.store.findMany<AccountRow>('account', {
    where: [{ field: 'userId', value: user.id }],
  })
  return rows.map(toLinked)
})

/** What `unlinkAccount` answers. */
export interface UnlinkResult {
  readonly success: true
}

/**
 * `POST /unlink-account`: removes a linked account. The last way to sign in cannot be
 * removed, so a user can never lock themselves out. It needs the current password or a fresh
 * session. The provider is asked to end the access it gave, when it has a way to.
 * @throws AuthwardError ACCOUNT_NOT_FOUND, LAST_ACCOUNT or SESSION_NOT_FRESH
 */
export const unlinkAccount: Endpoint<
  '/unlink-account',
  'POST',
  typeof unlinkAccountBody,
  undefined,
  UnlinkResult
> = createEndpoint(
  '/unlink-account',
  { method: 'POST', stepUp: true, blockImpersonation: true, body: unlinkAccountBody },
  async (ctx): Promise<UnlinkResult> => {
    const { user, session } = await requireSession(ctx)
    await confirmIdentity(ctx, session, ctx.body.password)
    const account = await findUserAccount(ctx, user.id, ctx.body)
    const { store } = ctx.context
    await store.transaction(async (tx) => {
      const total = await tx.count('account', [{ field: 'userId', value: user.id }])
      if (total <= 1) throw new AuthwardError('LAST_ACCOUNT')
      await tx.delete('account', [{ field: 'id', value: account.id }])
    })
    await notifyAccount(ctx, user, 'account-unlinked', account.providerId)
    await revokeGrants(ctx.context, [account])
    return { success: true }
  },
)
