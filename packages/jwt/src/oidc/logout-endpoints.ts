import {
  AuthwardError,
  authUrl,
  clearSessionCookies,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  getCurrentSession,
  type Redirect,
  requireSession,
  type SessionData,
  type StandardSchemaV1,
  withQuery,
} from '@authward/core'
import { z } from 'zod'
import { logoutPage } from './logout-page'
import {
  LOGOUT_POST_PARAM,
  openLogout,
  openLogoutPost,
  type PendingLogout,
  readLogoutRequest,
  sealLogout,
  sealLogoutPost,
} from './logout-request'
import { isForm, oidcJson } from './oauth'
import type { Provider } from './provider'
import { describeRedirect } from './redirect-uri'

const anything: z.ZodUnknown = z.unknown()

/** The logout page reads the request with this query. */
export type LogoutQuery = { logout_request: string }
/** The logout page's answer. */
export type LogoutBody = { logout_request: string }

const logoutInput: z.ZodType<LogoutQuery, LogoutQuery> = z.object({
  logout_request: z.string().min(1).max(8192),
})

/** What the logout page shows. */
export interface LogoutInfo {
  /** The app that asks, or `null` when it did not say. */
  readonly clientName: string | null
  /** The site, or the scheme of the app, that the user goes to afterwards, or `null`. */
  readonly redirectOrigin: string | null
}

/** The logout routes (OpenID Connect RP-Initiated Logout 1.0). */
export type LogoutEndpoints = {
  readonly oidcLogout: Endpoint<
    '/oidc/logout',
    'GET',
    undefined,
    StandardSchemaV1<unknown>,
    Redirect | Response
  >
  readonly oidcLogoutPost: Endpoint<
    '/oidc/logout',
    'POST',
    StandardSchemaV1<unknown>,
    undefined,
    Redirect | Response
  >
  readonly oidcLogoutInfo: Endpoint<
    '/oidc/logout/confirm',
    'GET',
    undefined,
    StandardSchemaV1<LogoutQuery>,
    LogoutInfo
  >
  readonly oidcLogoutConfirm: Endpoint<
    '/oidc/logout/confirm',
    'POST',
    StandardSchemaV1<LogoutBody>,
    undefined,
    Redirect | { redirectTo: string }
  >
}

/** Ends the session. The event makes back-channel logout tell the other apps. */
async function signOut(ctx: EndpointContext, { session, user }: SessionData): Promise<void> {
  const stored = await ctx.context.sessions.findById(session.id)
  if (stored) await ctx.context.sessions.revoke(stored)
  clearSessionCookies(ctx)
  await emitEvent(ctx, { type: 'sign-out', userId: user.id, sessionId: session.id })
}

async function resolveLogoutInput(ctx: EndpointContext): Promise<unknown | null> {
  const query = (ctx.query ?? {}) as Record<string, unknown>
  if (!(LOGOUT_POST_PARAM in query)) return query
  const handle = query[LOGOUT_POST_PARAM]
  if (typeof handle !== 'string') return null
  return openLogoutPost(ctx.context, handle)
}

async function logout(ctx: EndpointContext, provider: Provider): Promise<Redirect | Response> {
  ctx.setHeader('cache-control', 'no-store')
  const { context } = ctx
  const { settings } = provider
  const input = await resolveLogoutInput(ctx)
  if (input === null)
    return oidcJson(
      { error: 'invalid_request', error_description: 'The logout request is invalid or expired.' },
      400,
    )
  const request = await readLogoutRequest(context, provider, input)
  if (typeof request === 'string')
    return oidcJson({ error: 'invalid_request', error_description: request }, 400)
  const next = request.redirectTo ?? settings.loginPage
  const data = await getCurrentSession(ctx, { disableCookieCache: true })
  if (!data) return ctx.redirect(next)
  const { hint, clientName, redirectTo } = request
  // An ID token of this very session shows the user is leaving from an app they use. Any site
  // can link here without one, so then the user is asked.
  if (hint && hint.sub === data.user.id && hint.sid === data.session.id) {
    await signOut(ctx, data)
    return ctx.redirect(next)
  }
  const sessionId = data.session.id
  const sealed = await sealLogout(context, { sessionId, clientName, redirectTo })
  if (settings.logoutPage)
    return ctx.redirect(withQuery(settings.logoutPage, { logout_request: sealed }))
  return logoutPage(authUrl(ctx, '/oidc/logout/confirm'), sealed, clientName)
}

/** The request the page is about, for the session it was made in. */
async function pending(
  ctx: EndpointContext,
  sealed: string,
): Promise<{ data: SessionData; request: PendingLogout }> {
  const data = await requireSession(ctx)
  const request = await openLogout(ctx.context, sealed, data.session.id)
  if (!request)
    throw new AuthwardError('INVALID_TOKEN', { message: 'This request is wrong or has expired.' })
  return { data, request }
}

/** Sign out here from an app, and the page that asks the user first. */
export function logoutEndpoints(provider: Provider): LogoutEndpoints {
  return {
    /** Signs the user out for an app, asking first unless its ID token is of this session. */
    oidcLogout: createEndpoint(
      '/oidc/logout',
      { method: 'GET', query: anything, blockImpersonation: true, oauthErrors: true },
      (ctx) => logout(ctx, provider),
    ),
    /**
     * The logout route for apps that post their parameters. Seals the parameters into a
     * short-lived one-time handle so `id_token_hint` never leaks into redirect URLs or logs.
     */
    oidcLogoutPost: createEndpoint(
      '/oidc/logout',
      { method: 'POST', body: anything, skipOriginCheck: true, oauthErrors: true },
      async (ctx): Promise<Redirect | Response> => {
        ctx.setHeader('cache-control', 'no-store')
        const handle = await sealLogoutPost(ctx.context, ctx.body)
        if (!handle)
          return oidcJson(
            {
              error: 'invalid_request',
              error_description: 'A logout parameter is repeated or too long.',
            },
            400,
          )
        return ctx.redirect(authUrl(ctx, '/oidc/logout', { [LOGOUT_POST_PARAM]: handle }), 303)
      },
    ),
    /** Reads a pending logout request, for the logout page. */
    oidcLogoutInfo: createEndpoint(
      '/oidc/logout/confirm',
      { method: 'GET', query: logoutInput },
      async (ctx): Promise<LogoutInfo> => {
        ctx.setHeader('cache-control', 'no-store')
        const { request } = await pending(ctx, ctx.query.logout_request)
        const { clientName, redirectTo } = request
        return {
          clientName,
          redirectOrigin: redirectTo ? describeRedirect(redirectTo).origin : null,
        }
      },
    ),
    /** Signs the user out after they agreed on the logout page. */
    oidcLogoutConfirm: createEndpoint(
      '/oidc/logout/confirm',
      { method: 'POST', body: logoutInput },
      async (ctx): Promise<Redirect | { redirectTo: string }> => {
        const { data, request } = await pending(ctx, ctx.body.logout_request)
        await signOut(ctx, data)
        const redirectTo = request.redirectTo ?? provider.settings.loginPage
        // The built-in page is a plain form, so its browser needs a redirect.
        return isForm(ctx.headers) ? ctx.redirect(redirectTo, 303) : { redirectTo }
      },
    ),
  }
}
