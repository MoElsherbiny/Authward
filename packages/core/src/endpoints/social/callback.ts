import { AuthwardError, isAuthwardError } from '../../domain/errors'
import { authUrl, withQuery } from '../../http/callback-url'
import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type Redirect,
} from '../../http/endpoint'
import { providerEndpoints } from '../../oauth/client'
import { reportOAuthFailure } from '../../oauth/failure'
import { completeOAuth, getProvider } from '../../oauth/flow'
import { linkToUser, userForProfile } from '../../oauth/link-user'
import { sealProviderProof } from '../../oauth/proof'
import { previewCallback } from '../../oauth/proxy'
import { consumeOAuthState, type OAuthState } from '../../oauth/state'
import type { OAuthProfile, OAuthProvider } from '../../oauth/types'
import { requireSession } from '../../session/current-session'
import { challengeUrl } from '../../sign-in/challenge-url'
import { completeSignIn } from '../../sign-in/gate'
import { type CallbackInput, callbackInput } from './schemas'

/** Apple sends the name once, as `{"name":{"firstName":…,"lastName":…}}` in `user`. */
function nameFromCallback(raw: string | undefined): string | undefined {
  if (!raw) return undefined
  try {
    const parsed = JSON.parse(raw) as { name?: { firstName?: unknown; lastName?: unknown } }
    const parts = [parsed.name?.firstName, parsed.name?.lastName].filter(
      (part): part is string => typeof part === 'string' && part.trim() !== '',
    )
    return parts.length > 0 ? parts.join(' ').slice(0, 200) : undefined
  } catch {
    return undefined
  }
}

function providerError(error: string): AuthwardError {
  return new AuthwardError(error === 'access_denied' ? 'ACCESS_DENIED' : 'PROVIDER_ERROR')
}

/**
 * RFC 9207: when the provider names its issuer in the callback, it must be the one this
 * provider is set up with, so a response from another provider can't be passed off as its.
 */
async function checkIssuer(ctx: EndpointContext, provider: OAuthProvider, iss: string) {
  const { issuer } = await providerEndpoints(provider, ctx.context.resolved.fetch)
  if (typeof issuer === 'string' && issuer !== iss) throw new AuthwardError('PROVIDER_ERROR')
}

async function finish(
  ctx: EndpointContext,
  provider: OAuthProvider,
  state: OAuthState,
  input: CallbackInput,
): Promise<string> {
  if (input.error) throw providerError(input.error)
  if (!input.code) throw new AuthwardError('NO_CODE')
  if (input.iss !== undefined) await checkIssuer(ctx, provider, input.iss)
  const result = await completeOAuth(ctx, provider, state, input.code)
  const name = result.profile.name ?? nameFromCallback(input.user)
  const profile: OAuthProfile = { ...result.profile, name }
  const done = state.callbackURL ?? '/'
  if (state.proveOnly) {
    const proof = await sealProviderProof(ctx, { provider, profile, tokens: result.tokens })
    return withQuery(done, { proof })
  }
  if (state.linkUserId) {
    const { user } = await requireSession(ctx)
    if (user.id !== state.linkUserId) throw new AuthwardError('UNAUTHORIZED')
    await linkToUser(ctx, user.id, { provider, profile, tokens: result.tokens })
    return done
  }
  const { user, isNew } = await userForProfile(ctx, { provider, profile, tokens: result.tokens })
  const signedIn = await completeSignIn(ctx, user, provider.id)
  if ('challenge' in signedIn) return challengeUrl(done, signedIn)
  return isNew ? (state.newUserCallbackURL ?? done) : done
}

function errorTarget(ctx: EndpointContext, state: OAuthState | undefined, error: unknown): string {
  if (!isAuthwardError(error)) throw error
  const target = state?.errorCallbackURL ?? state?.callbackURL ?? authUrl(ctx, '/error')
  return withQuery(target, { error: error.code.toLowerCase() })
}

/**
 * `GET /callback/:providerId`: where the provider sends the user back. The state must
 * match this browser and works once. Success redirects to `callbackURL`, or to
 * `newUserCallbackURL` for a new user. Failure redirects to `errorCallbackURL` with
 * `?error=state_mismatch` or another code in lower case.
 */
export const callbackOAuth: Endpoint<
  '/callback/:providerId',
  'GET',
  undefined,
  typeof callbackInput,
  Redirect
> = createEndpoint(
  '/callback/:providerId',
  { method: 'GET', blockImpersonation: true, query: callbackInput },
  async (ctx): Promise<Redirect> => {
    const providerId = ctx.params.providerId ?? ''
    let state: OAuthState | undefined
    try {
      const provider = getProvider(ctx, providerId)
      const preview = await previewCallback(ctx, provider.id, { ...ctx.query })
      if (preview) return ctx.redirect(preview)
      state = await consumeOAuthState(ctx, provider.id, ctx.query.state)
      return ctx.redirect(await finish(ctx, provider, state, ctx.query))
    } catch (error) {
      await reportOAuthFailure(ctx, { providerId, error, callback: ctx.query })
      return ctx.redirect(errorTarget(ctx, state, error))
    }
  },
)

/**
 * `POST /callback/:providerId`: for providers that post the answer, such as Apple. The
 * post comes from another site, so the browser leaves out `SameSite=Lax` cookies. It
 * redirects to the `GET` callback with the same values, where the cookies are sent.
 */
export const callbackOAuthPost: Endpoint<
  '/callback/:providerId',
  'POST',
  typeof callbackInput,
  undefined,
  Redirect
> = createEndpoint(
  '/callback/:providerId',
  { method: 'POST', body: callbackInput, skipOriginCheck: true },
  (ctx): Redirect => {
    const query: Record<string, string> = {}
    for (const [key, value] of Object.entries(ctx.body))
      if (typeof value === 'string') query[key] = value
    const id = encodeURIComponent(ctx.params.providerId ?? '')
    return ctx.redirect(authUrl(ctx, `/callback/${id}`, query), 303)
  },
)
