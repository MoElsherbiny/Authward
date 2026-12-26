import {
  type AuthContext,
  AuthwardError,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  requireSession,
  type SessionData,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { actorOf } from '../endpoints'
import { findResource } from '../resources'
import { issuerOf } from '../settings'
import { grantInfo, mayUse } from './access'
import {
  claimAuthorization,
  errorRedirect,
  findAuthorization,
  type GrantDraft,
  issueCode,
} from './authorizations'
import { activeUser } from './claims'
import { findOidcClient } from './clients'
import { stillAllowed } from './code-grant'
import { saveConsent } from './consents'
import type { Provider } from './provider'
import { describeRedirect, type RedirectKind } from './redirect-uri'
import type { AuthorizationRow, OidcClientRow } from './rows'
import type { OidcClientOrigin } from './types'

/** The consent page reads the request with this query. */
export type ConsentQuery = { consent_request: string }
/** The consent page's answer. */
export type ConsentBody = { consentRequest: string; accept: boolean }

const consentQuery: z.ZodType<ConsentQuery, ConsentQuery> = z.object({
  consent_request: z.string().min(1).max(128),
})
const consentBody: z.ZodType<ConsentBody, ConsentBody> = z.object({
  consentRequest: z.string().min(1).max(128),
  accept: z.boolean(),
})

/** What the consent page shows: who is asking, for what, and where the user goes next. */
export interface ConsentInfo {
  readonly clientId: string
  readonly clientName: string
  /** `false` for apps you did not add yourself. Say so on the page: the name is their word. */
  readonly verified: boolean
  /** Whether you added the app, it registered itself, or its id is a metadata document. */
  readonly clientOrigin: OidcClientOrigin
  /** The host that vouches for the app's metadata, or `null`. Show it next to the name. */
  readonly clientHost: string | null
  readonly scopes: readonly string[]
  /** The API the token will be for, when the app named one. Show it to the user. */
  readonly resource: string | null
  /** The site the user goes to next, or the scheme of an app, such as `com.example.app:`. */
  readonly redirectOrigin: string
  /** `web` for a site, `loopback` for a program on this device, `app` for an app's scheme. */
  readonly redirectKind: RedirectKind
  readonly expiresAt: Date
}

/** The consent routes. */
export type ConsentEndpoints = {
  readonly oidcConsentInfo: Endpoint<
    '/oidc/consent',
    'GET',
    undefined,
    StandardSchemaV1<ConsentQuery>,
    ConsentInfo
  >
  readonly oidcConsent: Endpoint<
    '/oidc/consent',
    'POST',
    StandardSchemaV1<ConsentBody>,
    undefined,
    { redirectTo: string }
  >
}

const wrong = (): AuthwardError =>
  new AuthwardError('INVALID_TOKEN', { message: 'This request is wrong or has expired.' })

/** The fields of a consent request that carry over to its code, for the session that agreed. */
function draftFrom(row: AuthorizationRow, { session }: SessionData): GrantDraft {
  const { clientId, userId, redirectURI, scopes, codeChallenge, resource, nonce, state } = row
  return {
    ...{ clientId, userId, redirectURI, scopes, codeChallenge, resource, nonce, state },
    dpopKey: row.dpopKey,
    sessionId: session.id,
    authTime: session.createdAt,
  }
}

/** Whether the client and the provider still offer all the request asks for. */
function stillServed(provider: Provider, row: AuthorizationRow, client: OidcClientRow): boolean {
  const { settings } = provider
  if (stillAllowed(settings, client, row.scopes).length !== row.scopes.length) return false
  return row.resource === null || findResource(settings.resources, row.resource) !== null
}

async function mayAccept(
  context: AuthContext,
  provider: Provider,
  row: AuthorizationRow,
  client: OidcClientRow,
): Promise<boolean> {
  const user = await activeUser(context, row.userId)
  if (!user) return false
  return mayUse(provider.settings, grantInfo(context, user, client, row.scopes, row.resource))
}

/** The open request with its client, for the user who started it and is not impersonated. */
async function pending(ctx: EndpointContext, provider: Provider, raw: string) {
  const data = await requireSession(ctx)
  if (await actorOf(ctx.context, data.session.id))
    throw new AuthwardError('FORBIDDEN', { message: 'Impersonated sessions cannot give consent.' })
  const row = await findAuthorization(ctx.context, 'consent', raw)
  const live = row && row.status === 'pending' && row.expiresAt > ctx.context.now()
  if (!row || !live || row.userId !== data.user.id) throw wrong()
  const client = await findOidcClient(ctx.context, provider.settings, row.clientId)
  if (!client || !stillServed(provider, row, client)) throw wrong()
  return { data, row, client }
}

/** Read a consent request, and answer it. Only the user who started it can do either. */
export function consentEndpoints(provider: Provider): ConsentEndpoints {
  return {
    /** Reads a pending consent request, for the consent page. */
    oidcConsentInfo: createEndpoint(
      '/oidc/consent',
      { method: 'GET', query: consentQuery },
      async (ctx): Promise<ConsentInfo> => {
        ctx.setHeader('cache-control', 'no-store')
        const { row, client } = await pending(ctx, provider, ctx.query.consent_request)
        const next = describeRedirect(row.redirectURI)
        return {
          clientId: client.clientId,
          clientName: client.name,
          verified: client.origin === 'server',
          clientOrigin: client.origin,
          clientHost: client.origin === 'metadata' ? new URL(client.clientId).host : null,
          scopes: row.scopes,
          resource: row.resource,
          redirectOrigin: next.origin,
          redirectKind: next.kind,
          expiresAt: row.expiresAt,
        }
      },
    ),
    /** Grants or denies a pending consent request. */
    oidcConsent: createEndpoint(
      '/oidc/consent',
      { method: 'POST', stepUp: true, blockImpersonation: true, body: consentBody },
      async (ctx): Promise<{ redirectTo: string }> => {
        const { context } = ctx
        const { data, row, client } = await pending(ctx, provider, ctx.body.consentRequest)
        if (!(await claimAuthorization(context, row.id))) throw wrong()
        const issuer = issuerOf(provider.jwt, context)
        const { userId, clientId, resource, scopes } = row
        const event = { userId, detail: { clientId } }
        if (!ctx.body.accept) {
          await emitEvent(ctx, { type: 'oidc.consent-denied', ...event })
          const why = 'The user turned the request down.'
          return { redirectTo: errorRedirect(row, issuer, 'access_denied', why) }
        }
        if (!(await mayAccept(context, provider, row, client))) {
          const why = 'This user may not use this app.'
          return { redirectTo: errorRedirect(row, issuer, 'access_denied', why) }
        }
        await saveConsent(context, { userId, clientId, resource }, scopes)
        await emitEvent(ctx, { type: 'oidc.consent-granted', ...event })
        return { redirectTo: await issueCode(context, draftFrom(row, data), issuer) }
      },
    ),
  }
}
