import { authUrl, checkCallbackURL, createEndpoint, type Endpoint } from '@authward/core'
import { REQUEST_TTL_MS } from './cache'
import { buildSaml, newRequestId, postPath } from './client-factory'
import { sealPostRequest } from './post-endpoint'
import { connectionFor } from './resolve'
import { signInSamlBody } from './schemas'
import type { ResolvedSaml } from './settings'
import { randomRelay, saveState } from './state'

/** What `POST /sign-in/saml` answers. */
export interface SamlRedirect {
  /** Where to send the browser: the identity provider, or a page here that posts to it. */
  readonly url: string
  /** `true` when the client should follow `url` by itself. */
  readonly redirect: boolean
}

/** `POST /sign-in/saml`. */
export type SignInSamlEndpoint = Endpoint<
  '/sign-in/saml',
  'POST',
  typeof signInSamlBody,
  undefined,
  SamlRedirect
>

/**
 * Builds `POST /sign-in/saml`: finds the connection for an email, an organization slug or
 * a provider id, makes a sign-in request and answers the identity provider's URL. The
 * request id and a random relay value go into an encrypted cookie, so only this browser
 * can finish the sign-in.
 */
export function signInSamlEndpoint(settings: ResolvedSaml): SignInSamlEndpoint {
  return createEndpoint(
    '/sign-in/saml',
    { method: 'POST', body: signInSamlBody },
    async (ctx): Promise<SamlRedirect> => {
      const { body } = ctx
      const callbackURL = checkCallbackURL(ctx, body.callbackURL)
      const errorCallbackURL = checkCallbackURL(ctx, body.errorCallbackURL)
      const newUserCallbackURL = checkCallbackURL(ctx, body.newUserCallbackURL)
      const row = await connectionFor(ctx.context, body)
      const relay = randomRelay()
      const requestId = newRequestId()
      const expiresAt = ctx.context.now().getTime() + REQUEST_TTL_MS
      const url =
        row.idpSsoBinding === 'post'
          ? authUrl(ctx, postPath(row.providerId), {
              request: await sealPostRequest(ctx.context, {
                connectionId: row.id,
                requestId,
                relay,
                expiresAt,
              }),
            })
          : await buildSaml({ ctx, settings, row, requestId }).getAuthorizeUrlAsync(relay, {})
      await saveState(ctx, {
        connectionId: row.id,
        requestId,
        relay,
        callbackURL,
        errorCallbackURL,
        newUserCallbackURL,
        expiresAt,
      })
      return { url, redirect: body.disableRedirect !== true }
    },
  )
}
