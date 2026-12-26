import {
  authUrl,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  isAuthwardError,
  type Redirect,
} from '@authward/core'
import type { Profile } from '@node-saml/node-saml'
import { acsPath, buildSaml, completePath } from './client-factory'
import { samlError } from './errors'
import { isAddressedTo, isDeliveredTo, parseXml } from './message'
import { resultFrom } from './profile'
import { refuseUnsafeResponse } from './response-check'
import { connectionByProvider } from './rows'
import { type AcsBody, acsBody } from './schemas-flow'
import type { ResolvedSaml } from './settings'
import { issueTicket } from './ticket'
import type { SamlConnection } from './types'

/** `POST /saml/acs/:providerId`, the assertion consumer service. */
export type SamlAcsEndpoint = Endpoint<
  '/saml/acs/:providerId',
  'POST',
  typeof acsBody,
  undefined,
  Redirect
>

/** The library checks who signed the response and for whom, but not where it was sent. */
function checkDelivery(
  ctx: EndpointContext,
  settings: ResolvedSaml,
  row: SamlConnection,
  encoded: string,
  profile: Profile,
): void {
  const acs = authUrl(ctx, acsPath(row.providerId))
  const xml = Buffer.from(encoded, 'base64').toString('utf8')
  if (!isAddressedTo(parseXml(xml, 'SAML_INVALID_RESPONSE'), acs))
    throw new Error('The Destination is not this endpoint')
  const now = ctx.context.now().getTime()
  const inResponseTo = typeof profile.inResponseTo === 'string' ? profile.inResponseTo : undefined
  if (
    !isDeliveredTo(profile.getAssertionXml?.() ?? '', acs, now, settings.clockSkewMs, inResponseTo)
  )
    throw new Error('No valid bearer confirmation has this endpoint as its Recipient')
}

async function checkedProfile(
  ctx: EndpointContext,
  settings: ResolvedSaml,
  row: SamlConnection,
  body: AcsBody,
): Promise<Profile> {
  refuseUnsafeResponse(body.SAMLResponse)
  const client = buildSaml({ ctx, settings, row })
  const form: Record<string, string> = { SAMLResponse: body.SAMLResponse }
  if (body.RelayState !== undefined) form.RelayState = body.RelayState
  try {
    const { profile } = await client.validatePostResponseAsync(form)
    if (profile) {
      checkDelivery(ctx, settings, row, body.SAMLResponse, profile)
      return profile
    }
  } catch (error) {
    // The reason stays in the server log: telling the sender which check failed helps forgers.
    ctx.context.logger.warn('saml: response refused', {
      providerId: row.providerId,
      reason: error instanceof Error ? error.message.slice(0, 200) : 'unknown',
    })
  }
  throw samlError('SAML_INVALID_RESPONSE')
}

/**
 * Builds `POST /saml/acs/:providerId`, where the identity provider posts its response. The
 * post comes from another site, so the browser sends no cookies with it. The response is
 * checked in full here (signature, issuer, audience, times, the request it answers, replay),
 * then the browser is sent on to `GET /saml/complete/:providerId` with a sealed one-time
 * ticket, where its cookie ties the answer to the request it started.
 */
export function samlAcsEndpoint(settings: ResolvedSaml): SamlAcsEndpoint {
  return createEndpoint(
    '/saml/acs/:providerId',
    { method: 'POST', body: acsBody, skipOriginCheck: true },
    async (ctx): Promise<Redirect> => {
      ctx.setHeader('referrer-policy', 'no-referrer')
      ctx.setHeader('cache-control', 'no-store')
      const providerId = ctx.params.providerId ?? ''
      const next = (query: Record<string, string>) =>
        ctx.redirect(authUrl(ctx, completePath(providerId), query), 303)
      try {
        const row = await connectionByProvider(ctx.context, providerId)
        if (!row?.enabled) throw samlError('SAML_NOT_FOUND')
        const profile = await checkedProfile(ctx, settings, row, ctx.body)
        const ticket = await issueTicket(ctx.context, resultFrom(profile, row, ctx.body.RelayState))
        return next({ ticket })
      } catch (error) {
        if (!isAuthwardError(error)) throw error
        await emitEvent(ctx, {
          type: 'saml.response-rejected',
          userId: null,
          detail: { providerId, code: error.code },
        })
        return next({ error: error.code.toLowerCase() })
      }
    },
  )
}
