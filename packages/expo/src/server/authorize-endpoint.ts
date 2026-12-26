import {
  AuthwardError,
  authUrl,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type Redirect,
  startOAuth,
} from '@authward/core'
import { checkAppCallback } from './app-callback'
import { expoError } from './errors'
import { type ExpoFlow, FLOW_TTL, openFlow, saveFlow } from './flow-cookie'
import { type AuthorizeQuery, authorizeQuery, CHALLENGE } from './schemas'
import type { ResolvedExpo } from './settings'

/** `GET /expo/authorize`. */
export type ExpoAuthorizeEndpoint = Endpoint<
  '/expo/authorize',
  'GET',
  undefined,
  typeof authorizeQuery,
  Redirect
>

type Ctx = EndpointContext<unknown, AuthorizeQuery>

/** The flow from the address: one the app started, or a plain provider sign-in. */
async function flowFrom(ctx: Ctx, settings: ResolvedExpo): Promise<ExpoFlow> {
  if (ctx.query.flow) {
    const flow = await openFlow(ctx, ctx.query.flow)
    if (!flow) throw expoError('EXPO_INVALID_FLOW')
    return flow
  }
  const challenge = ctx.query.challenge ?? ''
  if (!CHALLENGE.test(challenge)) throw expoError('EXPO_INVALID_CHALLENGE')
  return {
    callback: checkAppCallback(ctx, settings, ctx.query.callback ?? ''),
    challenge,
    expiresAt: ctx.context.now().getTime() + FLOW_TTL * 1000,
  }
}

/**
 * The identity provider's address for a work email, from the `sso` plugin's own endpoint. It
 * runs here, in the browser's request, because the state cookie must land in this browser.
 */
async function ssoUrl(ctx: Ctx, email: string, finish: string): Promise<string> {
  const plugin = ctx.context.resolved.plugins.find((item) => item.id === 'sso')
  const endpoint = Object.values(plugin?.endpoints ?? {}).find(
    (item) => item.path === '/sign-in/sso',
  )
  if (!endpoint) throw new AuthwardError('FEATURE_DISABLED')
  const urls = { callbackURL: finish, errorCallbackURL: finish, newUserCallbackURL: finish }
  const body = { email, ...urls, disableRedirect: true }
  const result = (await endpoint.run({ ...ctx, body, query: undefined })) as { url?: unknown }
  if (typeof result.url !== 'string') throw new AuthwardError('PROVIDER_ERROR')
  return result.url
}

/**
 * Builds `GET /expo/authorize`, which the app opens in the system browser. It checks the
 * app link and the PKCE challenge, keeps both in an encrypted cookie in that browser and
 * sends the user to the provider. The provider returns to `/expo/finish`.
 */
export function expoAuthorizeEndpoint(settings: ResolvedExpo): ExpoAuthorizeEndpoint {
  return createEndpoint(
    '/expo/authorize',
    { method: 'GET', query: authorizeQuery },
    async (ctx): Promise<Redirect> => {
      ctx.setHeader('cache-control', 'no-store')
      ctx.setHeader('referrer-policy', 'no-referrer')
      const flow = await flowFrom(ctx, settings)
      const finish = authUrl(ctx, '/expo/finish')
      if (flow.ssoEmail) {
        const url = await ssoUrl(ctx, flow.ssoEmail, finish)
        await saveFlow(ctx, flow)
        return ctx.redirect(url)
      }
      const providerId = flow.link?.provider ?? ctx.query.provider ?? ''
      const provider = ctx.context.resolved.socialProviders.get(providerId)
      if (!provider) throw new AuthwardError('PROVIDER_NOT_FOUND')
      await saveFlow(ctx, flow)
      const url = await startOAuth(ctx, provider, {
        callbackURL: finish,
        errorCallbackURL: finish,
        newUserCallbackURL: finish,
        linkUserId: undefined,
        ...(flow.link ? { proveOnly: true } : {}),
      })
      return ctx.redirect(url)
    },
  )
}
