import { authUrl, checkCallbackURL, createEndpoint, startOAuth } from '@authward/core'
import type { Post } from '../shared/endpoint-types'
import { type DiscoveryCache, providerFor } from './provider'
import { connectionFor } from './resolve'
import { type SignInSsoBody, signInSsoBody } from './schemas'
import type { ResolvedSso } from './settings'

/** What `POST /sign-in/sso` answers. */
export interface SsoRedirect {
  /** The identity provider's sign-in page. */
  readonly url: string
  /** `true` when the client should follow `url` by itself. */
  readonly redirect: boolean
}

/** `POST /sign-in/sso`. */
export type SignInSsoEndpoint = Post<'/sign-in/sso', SignInSsoBody, SsoRedirect>

/** The URL to register at the identity provider for a connection. */
export const ssoCallbackPath = (providerId: string): string =>
  `/sso/callback/${encodeURIComponent(providerId)}`

/**
 * Builds `POST /sign-in/sso`: finds the connection for an email, an organization slug or a
 * provider id, and answers the identity provider's sign-in URL. The callback URLs are
 * checked like every other redirect.
 */
export function signInSsoEndpoint(settings: ResolvedSso, cache: DiscoveryCache): SignInSsoEndpoint {
  return createEndpoint(
    '/sign-in/sso',
    { method: 'POST', body: signInSsoBody },
    async (ctx): Promise<SsoRedirect> => {
      const { body } = ctx
      const callbackURL = checkCallbackURL(ctx, body.callbackURL)
      const errorCallbackURL = checkCallbackURL(ctx, body.errorCallbackURL)
      const newUserCallbackURL = checkCallbackURL(ctx, body.newUserCallbackURL)
      const row = await connectionFor(ctx.context, body)
      const redirectURI = authUrl(ctx, ssoCallbackPath(row.providerId))
      const provider = await providerFor(
        ctx.context,
        cache,
        row,
        redirectURI,
        settings.disableSignUp,
      )
      const url = await startOAuth(ctx, provider, {
        callbackURL,
        errorCallbackURL,
        newUserCallbackURL,
        linkUserId: undefined,
        ...(body.email ? { loginHint: body.email } : {}),
      })
      return { url, redirect: body.disableRedirect !== true }
    },
  )
}
