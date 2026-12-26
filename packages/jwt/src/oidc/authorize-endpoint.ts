import {
  type AuthContext,
  authUrl,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  getCurrentSession,
  type Redirect,
  type SessionData,
  type StandardSchemaV1,
  withQuery,
} from '@authward/core'
import { z } from 'zod'
import { actorOf } from '../endpoints'
import { issuerOf } from '../settings'
import { grantInfo, mayUse } from './access'
import { createConsentRequest, errorRedirect, type GrantDraft, issueCode } from './authorizations'
import type { AuthorizeRequest } from './authorize-fields'
import { type ErrorTarget, parseAuthorize } from './authorize-request'
import { activeUser } from './claims'
import { isConfidential } from './clients'
import { hasConsent, saveConsent } from './consents'
import { isForm, type OidcErrorCode, oidcJson } from './oauth'
import type { Provider } from './provider'
import { consumePushedRequest, dropPushedRequest } from './pushed-requests'
import { askedNow, checkSession, REAUTH_PARAM, validReauthParam } from './reauthentication'
import { describeRedirect } from './redirect-uri'

/** The parameters are read by hand, so every mistake gets an OAuth error. */
const anything: z.ZodUnknown = z.unknown()

/** `GET /oidc/authorize`: the authorization code flow with PKCE. */
export type AuthorizeEndpoint = Endpoint<
  '/oidc/authorize',
  'GET',
  undefined,
  StandardSchemaV1<unknown>,
  Redirect | Response
>

/** `POST /oidc/authorize`: the same, with the parameters in a form. */
export type AuthorizePostEndpoint = Endpoint<
  '/oidc/authorize',
  'POST',
  StandardSchemaV1<unknown>,
  undefined,
  Redirect | Response
>

type Ctx = EndpointContext<undefined, unknown>

/** The authorize link with the text parameters of a query or form. */
function authorizeLink(ctx: EndpointContext, input: unknown, extra: Record<string, string> = {}) {
  const query: Record<string, string> = {}
  for (const [name, value] of Object.entries((input ?? {}) as Record<string, unknown>))
    if (typeof value === 'string') query[name] = value
  return authUrl(ctx, '/oidc/authorize', { ...query, ...extra })
}

/** Validates posted authorize form parameters, rejecting repeated/array or oversized values. */
function readPostedParams(input: unknown): Record<string, string> | string {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    return 'Send the parameters as a form.'
  const out: Record<string, string> = {}
  for (const [name, value] of Object.entries(input as Record<string, unknown>)) {
    const max = name === 'id_token_hint' ? 8192 : 2048
    if (typeof value !== 'string' || value.length > max) return `${name} is repeated or too long.`
    out[name] = value
  }
  return out
}

/** Sends the user to sign in, and back here with a validated or freshly minted reauth note. */
async function toLogin(
  ctx: Ctx,
  provider: Provider,
  request: AuthorizeRequest,
  data: SessionData | null,
): Promise<Redirect> {
  const note =
    (await validReauthParam(ctx, request)) ??
    (await askedNow(ctx, request, data?.session.id ?? null))
  return ctx.redirect(
    withQuery(provider.settings.loginPage, {
      callbackURL: authorizeLink(ctx, ctx.query, { [REAUTH_PARAM]: note }),
      ...(data !== null ? { prompt: 'login' } : {}),
      ...(request.loginHint ? { login_hint: request.loginHint } : {}),
    }),
  )
}

function draftOf(request: AuthorizeRequest, data: SessionData): GrantDraft {
  const { client, redirectURI, scopes, codeChallenge, resource, nonce, state, dpopKey } = request
  return {
    ...{ redirectURI, scopes, codeChallenge, resource, nonce, state, dpopKey },
    clientId: client.clientId,
    userId: data.user.id,
    sessionId: data.session.id,
    authTime: data.session.createdAt,
  }
}

async function needsConsent(
  context: AuthContext,
  request: AuthorizeRequest,
  userId: string,
): Promise<boolean> {
  const { client, redirectURI, resource, scopes } = request
  if (request.prompts.has('consent')) return true
  // Any program on the device can pose as a native app, so the user decides every time
  // (RFC 8252 section 8.6).
  if (!isConfidential(client) && describeRedirect(redirectURI).kind !== 'web') return true
  if (client.skipConsent) return false
  return !(await hasConsent(context, { userId, clientId: client.clientId, resource }, scopes))
}

/** Uses up a pushed request on a terminal failure redirect. */
async function finish(ctx: Ctx, location: string): Promise<Redirect> {
  const uri = (ctx.query as Record<string, unknown> | null)?.request_uri
  if (typeof uri === 'string') await dropPushedRequest(ctx.context, uri)
  return ctx.redirect(location)
}

/** Atomically claims a pushed request_uri before issuing a code or consent request. */
async function claimIfPushed(ctx: Ctx, clientId: string): Promise<boolean> {
  const uri = (ctx.query as Record<string, unknown> | null)?.request_uri
  if (typeof uri !== 'string') return true
  return consumePushedRequest(ctx.context, uri, clientId)
}

const BAD_PUSHED = () =>
  oidcJson(
    {
      error: 'invalid_request_uri',
      error_description: 'The request_uri is wrong, used or expired.',
    },
    400,
  )

async function decide(
  ctx: Ctx,
  provider: Provider,
  request: AuthorizeRequest,
): Promise<Redirect | Response> {
  const { context } = ctx
  const { client, scopes, resource } = request
  const issuer = issuerOf(provider.jwt, context)
  const silent = request.prompts.has('none')
  const fail = (error: OidcErrorCode, description: string) =>
    finish(ctx, errorRedirect(request, issuer, error, description))
  const data = await getCurrentSession(ctx, { disableCookieCache: true })
  const check = await checkSession(ctx, provider, request, data)
  if (check === 'refused') return fail('login_required', 'The user did not sign in again.')
  if (!data || check === 'sign-in')
    return silent
      ? fail('login_required', 'The user has to sign in.')
      : toLogin(ctx, provider, request, data)
  const user = await activeUser(context, data.user.id)
  // An admin acting as a user must not hand that user's identity to another app.
  if (!user || (await actorOf(context, data.session.id)))
    return fail('access_denied', 'This user may not sign in to apps.')
  if (!(await mayUse(provider.settings, grantInfo(context, user, client, scopes, resource))))
    return fail('access_denied', 'This user may not use this app.')
  const draft = draftOf(request, data)
  if (await needsConsent(context, request, user.id)) {
    if (silent) return fail('consent_required', 'The user has to agree.')
    if (!(await claimIfPushed(ctx, client.clientId))) return BAD_PUSHED()
    const id = await createConsentRequest(context, draft)
    return ctx.redirect(withQuery(provider.settings.consentPage, { consent_request: id }))
  }
  if (!(await claimIfPushed(ctx, client.clientId))) return BAD_PUSHED()
  await saveConsent(context, { userId: user.id, clientId: client.clientId, resource }, scopes)
  const location = await issueCode(context, draft, issuer)
  await emitEvent(ctx, {
    type: 'oidc.code-issued',
    userId: user.id,
    detail: { clientId: client.clientId },
  })
  return ctx.redirect(location)
}

/**
 * The authorize route. The client and redirect URI are checked before anything is sent
 * back to the client. Signed-out users go to `loginPage`; users who have not yet agreed to
 * the scopes go to `consentPage`. A code lives 60 seconds and works once.
 */
export function authorizeEndpoint(provider: Provider): AuthorizeEndpoint {
  return createEndpoint(
    '/oidc/authorize',
    { method: 'GET', query: anything, oauthErrors: true },
    async (ctx): Promise<Redirect | Response> => {
      ctx.setHeader('cache-control', 'no-store')
      const parsed = await parseAuthorize(ctx.context, ctx.query, provider.settings)
      if ('client' in parsed) return decide(ctx, provider, parsed)
      const { error, description } = parsed
      const target: ErrorTarget | null = parsed.target
      // A browser shows this page, so no 401 challenge: it would open a login box.
      if (!target) return oidcJson({ error, error_description: description }, 400)
      const issuer = issuerOf(provider.jwt, ctx.context)
      return finish(ctx, errorRedirect(target, issuer, error, description))
    },
  )
}

/**
 * The authorize route for clients that post their parameters. Rejects duplicate/malformed form
 * parameters with 400, then redirects to GET so the user's cookies arrive.
 */
export function authorizePostEndpoint(): AuthorizePostEndpoint {
  return createEndpoint(
    '/oidc/authorize',
    { method: 'POST', body: anything, skipOriginCheck: true, oauthErrors: true },
    (ctx): Redirect | Response => {
      if (ctx.request && !isForm(ctx.headers))
        return oidcJson(
          { error: 'invalid_request', error_description: 'Send the request as a form.' },
          400,
        )
      const params = readPostedParams(ctx.body)
      if (typeof params === 'string')
        return oidcJson({ error: 'invalid_request', error_description: params }, 400)
      return ctx.redirect(authUrl(ctx, '/oidc/authorize', params), 303)
    },
  )
}
