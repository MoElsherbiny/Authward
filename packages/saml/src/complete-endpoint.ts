import {
  authUrl,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  isAuthwardError,
  type Redirect,
  withQuery,
} from '@authward/core'
import { samlError } from './errors'
import { finishSignIn } from './finish'
import { connectionByProvider } from './rows'
import { completeQuery } from './schemas-flow'
import type { ResolvedSaml } from './settings'
import { type SamlState, sameValue, takeState } from './state'
import { redeemTicket, type SamlResult } from './ticket'
import type { SamlConnection } from './types'

/** `GET /saml/complete/:providerId`. */
export type SamlCompleteEndpoint = Endpoint<
  '/saml/complete/:providerId',
  'GET',
  undefined,
  typeof completeQuery,
  Redirect
>

/**
 * Ties the answer to the browser. An answer to a request must come back to the browser
 * that made it, with the same relay value. An answer to no request is an IdP-initiated
 * sign-in, which the connection must allow.
 * @throws AuthwardError SAML_REQUEST_MISMATCH, SAML_IDP_INITIATED_DISABLED
 */
async function checkBinding(row: SamlConnection, result: SamlResult, state: SamlState | null) {
  if (result.inResponseTo === undefined) {
    if (!row.allowIdpInitiated) throw samlError('SAML_IDP_INITIATED_DISABLED')
    return null
  }
  const bound =
    state !== null &&
    state.connectionId === row.id &&
    result.relay !== undefined &&
    (await sameValue(state.requestId, result.inResponseTo)) &&
    (await sameValue(state.relay, result.relay))
  if (!bound) throw samlError('SAML_REQUEST_MISMATCH')
  return state
}

function errorTarget(ctx: EndpointContext, state: SamlState | null, code: string): string {
  const target = state?.errorCallbackURL ?? state?.callbackURL ?? authUrl(ctx, '/error')
  return withQuery(target, { error: code })
}

/**
 * Builds `GET /saml/complete/:providerId`: redeems the one-time ticket from the response
 * route, checks it answers this browser's request and signs the user in. Failure
 * redirects to the error callback with `?error=` and a lower-case code.
 */
export function samlCompleteEndpoint(settings: ResolvedSaml): SamlCompleteEndpoint {
  return createEndpoint(
    '/saml/complete/:providerId',
    { method: 'GET', blockImpersonation: true, query: completeQuery },
    async (ctx): Promise<Redirect> => {
      ctx.setHeader('referrer-policy', 'no-referrer')
      ctx.setHeader('cache-control', 'no-store')
      const state = await takeState(ctx)
      try {
        if (ctx.query.error) return ctx.redirect(errorTarget(ctx, state, ctx.query.error))
        const row = await connectionByProvider(ctx.context, ctx.params.providerId ?? '')
        if (!row?.enabled || !ctx.query.ticket) throw samlError('SAML_NOT_FOUND')
        const result = await redeemTicket(ctx.context, row.id, ctx.query.ticket)
        const bound = await checkBinding(row, result, state)
        return ctx.redirect(await finishSignIn(ctx, settings, row, result, bound))
      } catch (error) {
        if (!isAuthwardError(error)) throw error
        return ctx.redirect(errorTarget(ctx, state, error.code.toLowerCase()))
      }
    },
  )
}
