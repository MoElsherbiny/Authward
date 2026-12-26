import {
  AuthwardError,
  authUrl,
  challengeUrl,
  completeOAuth,
  completeSignIn,
  consumeOAuthState,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  findUserByEmail,
  isAuthwardError,
  mayHoldSession,
  normalizeEmail,
  type OAuthState,
  type Redirect,
  reportOAuthFailure,
  userForProfile,
  withQuery,
} from '@authward/core'
import { ssoError } from './errors'
import { groupsOf } from './membership'
import { type DiscoveryCache, providerFor } from './provider'
import { emailDomain } from './resolve'
import { connectionByProvider, eq, verifiedOwner } from './rows'
import { type SsoCallbackQuery, ssoCallbackQuery } from './schemas'
import type { ResolvedSso } from './settings'
import { ssoCallbackPath } from './sign-in-endpoint'
import { SSO_SYNC_FACT, type SsoSignInSync } from './sync-state'
import type { SsoConnectionRow } from './types'

/** `GET /sso/callback/:providerId`. */
export type SsoCallbackEndpoint = Endpoint<
  '/sso/callback/:providerId',
  'GET',
  undefined,
  typeof ssoCallbackQuery,
  Redirect
>

async function existingUserId(
  ctx: EndpointContext,
  providerId: string,
  accountId: string,
  email: string,
): Promise<string | null> {
  const { store } = ctx.context
  const account = await store.findOne<{ userId: string; providerId: string; accountId: string }>(
    'account',
    eq({ providerId, accountId }),
  )
  if (account && account.providerId === providerId && account.accountId === accountId)
    return account.userId
  const user = await findUserByEmail(store, normalizeEmail(email))
  return user?.id ?? null
}

async function assertMaySignIn(
  ctx: EndpointContext,
  providerId: string,
  accountId: string,
  email: string,
): Promise<void> {
  const targetId = await existingUserId(ctx, providerId, accountId, email)
  if (!targetId || (await mayHoldSession(ctx, targetId))) return
  await emitEvent(ctx, {
    type: 'sign-in.blocked',
    userId: targetId,
    detail: { method: providerId, reason: 'access-ended' },
  })
  throw new AuthwardError('SIGN_IN_BLOCKED')
}

function guardedContext(ctx: EndpointContext, cache: DiscoveryCache): EndpointContext {
  return {
    ...ctx,
    context: {
      ...ctx.context,
      resolved: { ...ctx.context.resolved, fetch: cache.guardFetch(ctx.context.resolved.fetch) },
    },
  }
}

async function finish(
  ctx: EndpointContext,
  settings: ResolvedSso,
  cache: DiscoveryCache,
  row: SsoConnectionRow,
  state: OAuthState,
): Promise<string> {
  const query: SsoCallbackQuery = ctx.query as SsoCallbackQuery
  if (query.error)
    throw new AuthwardError(query.error === 'access_denied' ? 'ACCESS_DENIED' : 'PROVIDER_ERROR')
  if (!query.code) throw new AuthwardError('NO_CODE')
  const redirectURI = authUrl(ctx, ssoCallbackPath(row.providerId))
  const provider = await providerFor(ctx.context, cache, row, redirectURI, settings.disableSignUp)
  const result = await completeOAuth(guardedContext(ctx, cache), provider, state, query.code)
  const email = result.profile.email
  // The identity provider speaks only for the domains its organization proved it owns.
  const owner = email ? await verifiedOwner(ctx.context, emailDomain(email)) : null
  if (!email || owner?.organizationId !== row.organizationId)
    throw ssoError('SSO_EMAIL_NOT_ALLOWED')
  const claim = result.profile.raw.email_verified
  // Many providers leave the claim out. One that says false let someone type any address.
  if ((claim === false || claim === 'false') && !row.trustUnverifiedEmail)
    throw ssoError('SSO_EMAIL_NOT_VERIFIED')
  const profile = { ...result.profile, emailVerified: true }
  await assertMaySignIn(ctx, provider.id, profile.id, email)
  const { user, isNew } = await userForProfile(ctx, {
    provider,
    profile,
    tokens: result.tokens,
    trusted: true,
  })
  const sync: SsoSignInSync = {
    connectionId: row.id,
    groups: groupsOf(result.profile.raw, row.groupsClaim),
    isNew,
  }
  const done = state.callbackURL ?? '/'
  const signedIn = await completeSignIn(ctx, user, provider.id, {
    sso: true,
    [SSO_SYNC_FACT]: sync,
  })
  if ('challenge' in signedIn) return challengeUrl(done, signedIn)
  return isNew ? (state.newUserCallbackURL ?? done) : done
}

function errorTarget(ctx: EndpointContext, state: OAuthState | undefined, error: unknown): string {
  if (!isAuthwardError(error)) throw error
  const target = state?.errorCallbackURL ?? state?.callbackURL ?? authUrl(ctx, '/error')
  return withQuery(target, { error: error.code.toLowerCase() })
}

/**
 * Builds `GET /sso/callback/:providerId`, where the identity provider sends the user back.
 * The state must match this browser and works once. The email must be on a domain the
 * connection's organization verified, and the user joins that organization with the role
 * the provider's groups map to. Failure redirects with `?error=` and a lower-case code.
 */
export function ssoCallbackEndpoint(
  settings: ResolvedSso,
  cache: DiscoveryCache,
): SsoCallbackEndpoint {
  return createEndpoint(
    '/sso/callback/:providerId',
    { method: 'GET', blockImpersonation: true, query: ssoCallbackQuery },
    async (ctx): Promise<Redirect> => {
      let state: OAuthState | undefined
      try {
        const row = await connectionByProvider(ctx.context, ctx.params.providerId ?? '')
        if (!row?.enabled) throw ssoError('SSO_NOT_FOUND')
        state = await consumeOAuthState(ctx, `sso-${row.id}`, ctx.query.state)
        return ctx.redirect(await finish(ctx, settings, cache, row, state))
      } catch (error) {
        await reportOAuthFailure(ctx, {
          providerId: `sso-${ctx.params.providerId ?? ''}`,
          error,
          callback: ctx.query,
        })
        return ctx.redirect(errorTarget(ctx, state, error))
      }
    },
  )
}
