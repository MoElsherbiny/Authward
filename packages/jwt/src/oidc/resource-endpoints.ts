import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { readDpopKey } from '../dpop-proof'
import { extraClaims, grantInfo } from './access'
import { activeUser, scopeClaims } from './claims'
import { authenticateOidcClient, CLIENT_FIELDS } from './client-proof'
import { findOidcClient, isConfidential } from './clients'
import { findRefreshGrant, revokeGrant } from './grants'
import { introspect, liveAccessToken, readOwnToken } from './live-tokens'
import { badField, isForm, oidcError, oidcJson, readFields } from './oauth'
import type { Provider } from './provider'
import type { OidcClientRow } from './rows'

const anyBody: z.ZodUnknown = z.unknown()
type Get<P extends string> = Endpoint<P, 'GET', undefined, undefined, Response>
type Post<P extends string> = Endpoint<P, 'POST', StandardSchemaV1<unknown>, undefined, Response>
type Ctx = EndpointContext<unknown, unknown>

/** Userinfo, revocation and introspection. */
export type ResourceEndpoints = {
  readonly oidcUserinfo: Get<'/oidc/userinfo'>
  readonly oidcUserinfoPost: Post<'/oidc/userinfo'>
  readonly oidcRevoke: Post<'/oidc/revoke'>
  readonly oidcIntrospect: Post<'/oidc/introspect'>
}

const TOKEN_FIELDS = ['token', 'token_type_hint', ...CLIENT_FIELDS] as const
const TOKEN = /^(Bearer|DPoP) ([A-Za-z0-9._~+/=-]+)$/i

/** The claims of the request's access token. A token bound to a key needs a proof of it. */
async function presentedToken(ctx: Ctx, provider: Provider) {
  const [, scheme, token] = TOKEN.exec(ctx.headers.get('authorization') ?? '') ?? []
  if (!scheme || !token) return null
  const claims = await liveAccessToken(ctx.context, provider, token)
  const bound = (claims?.cnf as { jkt?: string } | undefined)?.jkt ?? null
  if (scheme.toLowerCase() === 'bearer') return bound === null ? claims : null
  const proof = await readDpopKey(ctx, token)
  return proof.ok && proof.key !== null && proof.key === bound ? claims : null
}

async function userinfo(ctx: Ctx, provider: Provider): Promise<Response> {
  const { context } = ctx
  const claims = await presentedToken(ctx, provider)
  const scopes = claims?.scope.split(' ') ?? []
  const user = claims ? await activeUser(context, claims.sub) : null
  const client = claims && (await findOidcClient(context, provider.settings, claims.client_id))
  if (!claims || !user || !client || !scopes.includes('openid'))
    return oidcError('invalid_token', 'The access token is missing, invalid or expired.')
  const info = grantInfo(context, user, client, scopes, null)
  const extra = await extraClaims(provider.settings.getUserinfoClaims, info)
  return oidcJson({ ...extra, ...scopeClaims(user, scopes), sub: user.id })
}

/** The token a client asks about, once the client has proved itself, or the error. */
async function tokenRequest(
  ctx: Ctx,
  provider: Provider,
): Promise<{ readonly token: string; readonly client: OidcClientRow } | Response> {
  if (ctx.request && !isForm(ctx.headers))
    return oidcError('invalid_request', 'Send the request as a form.')
  const read = readFields(ctx.body, TOKEN_FIELDS, 8192)
  if (!read.ok) return oidcError('invalid_request', badField(read.bad))
  if (!read.fields.token) return oidcError('invalid_request', 'token is required.')
  const client = await authenticateOidcClient(ctx, provider.jwt, provider.settings, read.fields)
  if (!client) return oidcError('invalid_client', 'Client authentication failed.')
  return { token: read.fields.token, client }
}

/** Ends the sign-in a token belongs to, when it is this client's token. */
async function revoke(ctx: Ctx, provider: Provider, token: string, clientId: string) {
  const { context } = ctx
  const refresh = await findRefreshGrant(context, token)
  if (refresh?.grant.clientId === clientId) return revokeGrant(context, refresh.grant.grantId)
  const claims = await readOwnToken(context, provider, token)
  if (claims?.client_id === clientId && typeof claims.grant_id === 'string')
    await revokeGrant(context, claims.grant_id)
}

/** The resource routes. Userinfo takes the access token in the `Authorization` header. */
export function resourceEndpoints(provider: Provider): ResourceEndpoints {
  return {
    /** Returns the user's claims for an access token. */
    oidcUserinfo: createEndpoint(
      '/oidc/userinfo',
      { method: 'GET', cors: true, oauthErrors: true },
      (ctx) => userinfo(ctx, provider),
    ),
    /** Returns the user's claims for an access token, sent as a form. */
    oidcUserinfoPost: createEndpoint(
      '/oidc/userinfo',
      { method: 'POST', body: anyBody, cors: true, oauthErrors: true },
      (ctx) => userinfo(ctx, provider),
    ),
    // A token that is unknown or another client's gets the same empty 200, so nothing leaks.
    /**
     * Token revocation (RFC 7009). A refresh or access token ends the whole sign-in it came
     * from. An API that checks access tokens on its own takes them until they expire.
     */
    oidcRevoke: createEndpoint(
      '/oidc/revoke',
      { method: 'POST', body: anyBody, cors: true, oauthErrors: true },
      async (ctx): Promise<Response> => {
        const request = await tokenRequest(ctx, provider)
        if (request instanceof Response) return request
        await revoke(ctx, provider, request.token, request.client.clientId)
        return oidcJson({})
      },
    ),
    /**
     * Token introspection (RFC 7662), for confidential clients: about their own tokens, and
     * about tokens for the APIs in their `introspects`.
     */
    oidcIntrospect: createEndpoint(
      '/oidc/introspect',
      { method: 'POST', body: anyBody, cors: true, oauthErrors: true },
      async (ctx): Promise<Response> => {
        const request = await tokenRequest(ctx, provider)
        if (request instanceof Response) return request
        if (!isConfidential(request.client))
          return oidcError('invalid_client', 'Only confidential clients may introspect.')
        return oidcJson(await introspect(ctx.context, provider, request.token, request.client))
      },
    ),
  }
}
