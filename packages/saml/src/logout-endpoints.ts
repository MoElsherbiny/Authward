import {
  authUrl,
  checkCallbackURL,
  clearSessionCookies,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  getCurrentSession,
  isAuthwardError,
  type Redirect,
  requireSession,
  withQuery,
} from '@authward/core'
import type { Profile } from '@node-saml/node-saml'
import { StoreCacheProvider } from './cache'
import { buildLogoutSaml, logoutDonePath, sloPath } from './client-factory'
import { samlError } from './errors'
import { saveLogout, takeLogout } from './logout-state'
import { inflateMessage, type LogoutMessage, readLogoutMessage, sameUrl } from './message'
import { refuseUnsafeResponse } from './response-check'
import { connectionByProvider, eq, findConnection } from './rows'
import { completeQuery, logoutBody, type SloMessage, sloBody, sloQuery } from './schemas-flow'
import { endSessions, type SamlSessionRow, SESSION_MODEL, sessionsNamed } from './session-link'
import type { ResolvedSaml } from './settings'
import type { SamlRedirect } from './sign-in-endpoint'
import type { SamlConnection } from './types'

/** The single logout routes. */
export type SamlLogoutEndpoints = {
  readonly samlLogout: Endpoint<'/saml/logout', 'POST', typeof logoutBody, undefined, SamlRedirect>
  readonly samlSloRedirect: Endpoint<
    '/saml/slo/:providerId',
    'GET',
    undefined,
    typeof sloQuery,
    Redirect
  >
  readonly samlSloPost: Endpoint<
    '/saml/slo/:providerId',
    'POST',
    typeof sloBody,
    undefined,
    Redirect
  >
  readonly samlLogoutDone: Endpoint<
    '/saml/logout/done',
    'GET',
    undefined,
    typeof completeQuery,
    Redirect
  >
}

/** SHA-1 can be forged, so only these may sign a message in a URL. */
const STRONG = /^http:\/\/www\.w3\.org\/2001\/04\/xmldsig-more#(rsa|ecdsa)-sha(256|384|512)$/

/** A logout message whose signature, sender and address were checked. */
interface Checked {
  readonly message: LogoutMessage
  readonly profile: Profile | null
}

async function checkMessage(
  ctx: EndpointContext,
  settings: ResolvedSaml,
  row: SamlConnection,
  input: SloMessage,
): Promise<Checked> {
  const client = buildLogoutSaml({ ctx, settings, row })
  const encoded = input.SAMLRequest ?? input.SAMLResponse ?? ''
  const isRequest = input.SAMLRequest !== undefined
  let message: LogoutMessage
  let profile: Profile | null
  if (ctx.method === 'GET') {
    if (!STRONG.test(input.SigAlg ?? '') || !ctx.request) throw samlError('SAML_INVALID_LOGOUT')
    // The signature covers the query exactly as it was sent, so verify before reading fields.
    const query = new URL(ctx.request.url).search.slice(1)
    profile = (await client.validateRedirectAsync(query)).profile
    message = readLogoutMessage(inflateMessage(encoded))
  } else {
    refuseUnsafeResponse(encoded)
    profile = isRequest
      ? (await client.validatePostRequestAsync({ SAMLRequest: encoded })).profile
      : (await client.validatePostResponseAsync({ SAMLResponse: encoded })).profile
    message = readLogoutMessage(Buffer.from(encoded, 'base64').toString('utf8'))
  }
  if ((message.kind === 'LogoutRequest') !== isRequest) throw samlError('SAML_INVALID_LOGOUT')
  if (profile?.ID && message.id !== profile.ID) throw samlError('SAML_INVALID_LOGOUT')
  if (!sameUrl(message.destination, authUrl(ctx, sloPath(row.providerId))))
    throw new Error('The Destination is not this endpoint')
  return { message, profile }
}

/** Accepts a request once, and only for as long as a request stays fresh. */
async function claimRequest(
  ctx: EndpointContext,
  settings: ResolvedSaml,
  row: SamlConnection,
  { id, issuedAt }: LogoutMessage,
): Promise<void> {
  const now = ctx.context.now().getTime()
  const until = issuedAt + settings.maxAssertionAgeMs + settings.clockSkewMs
  if (!Number.isFinite(until) || until <= now || issuedAt - settings.clockSkewMs > now)
    throw new Error('The logout request is too old, or from the future')
  const seen = new StoreCacheProvider(ctx.context, row.id)
  if (!(await seen.saveIfAbsentAsync(`logout:${id}`, '', until)))
    throw new Error('The logout request was already used')
}

/** Ends the user's sessions and answers the identity provider. */
async function answerRequest(
  ctx: EndpointContext,
  settings: ResolvedSaml,
  row: SamlConnection,
  { message, profile }: Checked,
  relay: string | undefined,
): Promise<string> {
  if (!profile?.nameID) throw new Error('The logout request names no user')
  await claimRequest(ctx, settings, row, message)
  const named = await sessionsNamed(ctx.context, row.id, profile.nameID, message.sessionIndexes)
  const current = await getCurrentSession(ctx, { disableCookieCache: true })
  await endSessions(ctx, named)
  if (current && named.some(({ sessionId }) => sessionId === current.session.id))
    clearSessionCookies(ctx)
  await emitEvent(ctx, {
    type: 'saml.logout',
    userId: named[0]?.userId ?? null,
    detail: {
      organizationId: row.organizationId,
      providerId: row.providerId,
      sessionsEnded: named.length,
    },
  })
  if (!row.idpSloUrl) return '/'
  const client = buildLogoutSaml({ ctx, settings, row })
  return client.getLogoutResponseUrlAsync(profile, relay ?? '', {}, true)
}

async function handleSlo(
  ctx: EndpointContext,
  settings: ResolvedSaml,
  input: SloMessage,
): Promise<Redirect> {
  ctx.setHeader('referrer-policy', 'no-referrer')
  ctx.setHeader('cache-control', 'no-store')
  const providerId = ctx.params.providerId ?? ''
  // A form post from the provider brings no cookies, so the next step is a request of its own.
  const done = (query: Record<string, string> = {}) =>
    ctx.redirect(authUrl(ctx, logoutDonePath, query), 303)
  const row = await connectionByProvider(ctx.context, providerId)
  if (!row) return done({ error: 'saml_not_found' })
  try {
    const checked = await checkMessage(ctx, settings, row, input)
    if (checked.message.kind === 'LogoutResponse') return done()
    return ctx.redirect(await answerRequest(ctx, settings, row, checked, input.RelayState), 303)
  } catch (error) {
    // The reason stays in the server log: telling the sender which check failed helps forgers.
    ctx.context.logger.warn('saml: logout message refused', {
      providerId,
      reason: error instanceof Error ? error.message.slice(0, 200) : 'unknown',
    })
    await emitEvent(ctx, {
      type: 'saml.logout-rejected',
      userId: null,
      detail: { providerId, organizationId: row.organizationId },
    })
    return done({
      error: isAuthwardError(error) ? error.code.toLowerCase() : 'saml_invalid_logout',
    })
  }
}

/** Ends the session here, then finds out whether the identity provider takes part. */
async function signOut(ctx: EndpointContext): Promise<SamlSessionRow | null> {
  const { session, user } = await requireSession(ctx)
  const link = await ctx.context.store.findOne<SamlSessionRow & Record<string, unknown>>(
    SESSION_MODEL,
    eq({ sessionId: session.id }),
  )
  const live = await ctx.context.sessions.findById(session.id)
  if (live) await ctx.context.sessions.revoke(live)
  clearSessionCookies(ctx)
  await emitEvent(ctx, { type: 'sign-out', userId: user.id, sessionId: session.id })
  return link
}

/** Builds {@link SamlLogoutEndpoints}. */
export function samlLogoutEndpoints(settings: ResolvedSaml): SamlLogoutEndpoints {
  const canSign = settings.signingKeys.length > 0
  return {
    /**
     * Signs the user out here, and answers where to send them to sign out at their identity
     * provider too. The session here has ended whatever happens there.
     */
    samlLogout: createEndpoint(
      '/saml/logout',
      { method: 'POST', body: logoutBody },
      async (ctx): Promise<SamlRedirect> => {
        const callbackURL = checkCallbackURL(ctx, ctx.body.callbackURL) ?? '/'
        const redirect = ctx.body.disableRedirect !== true
        const link = await signOut(ctx)
        const row = link && (await findConnection(ctx.context, link.connectionId))
        if (!link || !row?.enabled || !row.idpSloUrl || !canSign)
          return { url: callbackURL, redirect }
        const user = {
          issuer: row.idpEntityId,
          nameID: link.nameId,
          nameIDFormat:
            link.nameIdFormat ?? 'urn:oasis:names:tc:SAML:1.1:nameid-format:unspecified',
          ...(link.nameQualifier ? { nameQualifier: link.nameQualifier } : {}),
          ...(link.spNameQualifier ? { spNameQualifier: link.spNameQualifier } : {}),
          ...(link.sessionIndex ? { sessionIndex: link.sessionIndex } : {}),
        }
        const url = await buildLogoutSaml({ ctx, settings, row }).getLogoutUrlAsync(user, '', {})
        await saveLogout(ctx, callbackURL)
        return { url, redirect }
      },
    ),
    /** Takes logout requests and answers that the identity provider sends in the URL. */
    samlSloRedirect: createEndpoint(
      '/saml/slo/:providerId',
      { method: 'GET', query: sloQuery },
      (ctx): Promise<Redirect> => handleSlo(ctx, settings, ctx.query),
    ),
    /** Takes logout requests and answers that the identity provider posts as a form. */
    samlSloPost: createEndpoint(
      '/saml/slo/:providerId',
      { method: 'POST', body: sloBody, skipOriginCheck: true },
      (ctx): Promise<Redirect> => handleSlo(ctx, settings, ctx.body),
    ),
    /** Sends the browser back to the app after the identity provider signed the user out. */
    samlLogoutDone: createEndpoint(
      '/saml/logout/done',
      { method: 'GET', query: completeQuery },
      async (ctx): Promise<Redirect> => {
        const target = (await takeLogout(ctx)) ?? '/'
        const { error } = ctx.query
        return ctx.redirect(error ? withQuery(target, { error }) : target)
      },
    ),
  }
}
