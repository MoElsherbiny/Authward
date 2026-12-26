import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { readDpopKey } from '../dpop-proof'
import { findResource } from '../resources'
import { signToken } from '../token'
import type { ResolvedJwt } from '../types'
import { grantedScopes, parseTokenRequest, type TokenError } from './request'
import { authenticateClient, CLIENT_MODEL } from './service'
import type { ResolvedClientCredentials } from './types'

/** The body is read by hand, so every mistake gets an RFC 6749 error, not a validation error. */
const anyBody: z.ZodUnknown = z.unknown()

/** `POST /oauth2/token`: the OAuth 2.0 client credentials grant. */
export type ClientTokenEndpoint = Endpoint<
  '/oauth2/token',
  'POST',
  StandardSchemaV1<unknown>,
  undefined,
  Response
>

const DESCRIPTIONS: Readonly<Record<TokenError, string>> = {
  invalid_request: 'The request is missing a parameter or repeats one.',
  invalid_client: 'Client authentication failed.',
  unsupported_grant_type: 'Only the client_credentials grant is supported.',
  invalid_scope: 'The client may not ask for this scope.',
  invalid_target: 'The client may not ask for a token for this resource.',
  invalid_dpop_proof: 'The DPoP proof is wrong or was used.',
}

const NO_STORE = { 'cache-control': 'no-store', pragma: 'no-cache' }

function tokenError(error: TokenError): Response {
  const headers: Record<string, string> = { 'content-type': 'application/json', ...NO_STORE }
  if (error === 'invalid_client')
    headers['www-authenticate'] = 'Basic realm="authward", charset="UTF-8"'
  const status = error === 'invalid_client' ? 401 : 400
  const body = { error, error_description: DESCRIPTIONS[error] }
  return new Response(JSON.stringify(body), { status, headers })
}

function isForm(headers: Headers): boolean {
  const type = headers.get('content-type') ?? ''
  return type.toLowerCase().startsWith('application/x-www-form-urlencoded')
}

/** The API a request names, `null` when no resources are configured, or `false` when refused. */
function targetOf(
  settings: ResolvedClientCredentials,
  held: readonly string[],
  asked: string | undefined,
): string | null | false {
  if (asked === undefined) return held.length > 0 || settings.resources.size > 0 ? false : null
  const resource = findResource(settings.resources, asked)
  return resource !== null && held.includes(resource) ? resource : false
}

/** Answers a client credentials request, on this route or the provider's token route. */
export async function answerClientCredentials(
  ctx: EndpointContext,
  jwtSettings: ResolvedJwt,
  settings: ResolvedClientCredentials,
): Promise<Response> {
  if (ctx.request && !isForm(ctx.headers)) return tokenError('invalid_request')
  const parsed = parseTokenRequest(ctx.body, ctx.headers.get('authorization'))
  if (!parsed.ok) return tokenError(parsed.error)
  const client = await authenticateClient(ctx.context, parsed.clientId, parsed.clientSecret)
  if (!client) {
    await emitEvent(ctx, { type: 'oauth-client.auth-failed', userId: null })
    return tokenError('invalid_client')
  }
  const scopes = grantedScopes(parsed.scope, client.scopes ?? [])
  if (!scopes) return tokenError('invalid_scope')
  const resource = targetOf(settings, client.resources ?? [], parsed.resource)
  if (resource === false) return tokenError('invalid_target')
  const proof = await readDpopKey(ctx)
  if (!proof.ok) return tokenError('invalid_dpop_proof')
  const scope = scopes.join(' ')
  const token = await signToken(ctx.context, jwtSettings, {
    subject: client.clientId,
    claims: {
      client_id: client.clientId,
      scope,
      token_use: 'client',
      ...(proof.key ? { cnf: { jkt: proof.key } } : {}),
    },
    expiresIn: settings.expiresIn,
    resource,
    typ: 'client+jwt',
  })
  await ctx.context.store.update(CLIENT_MODEL, [{ field: 'id', value: client.id }], {
    lastUsedAt: ctx.context.now(),
  })
  await emitEvent(ctx, {
    type: 'oauth-client.token-issued',
    userId: null,
    detail: { clientId: client.clientId, scope },
  })
  const body = {
    access_token: token,
    token_type: proof.key ? 'DPoP' : 'Bearer',
    expires_in: settings.expiresIn,
    scope,
  }
  const headers = { 'content-type': 'application/json', ...NO_STORE }
  return new Response(JSON.stringify(body), { status: 200, headers })
}

/** The token route. It issues a short-lived JWT signed with the `jwt` plugin's keys. */
export function clientTokenEndpoint(
  jwtSettings: ResolvedJwt,
  settings: ResolvedClientCredentials,
): ClientTokenEndpoint {
  return createEndpoint(
    '/oauth2/token',
    { method: 'POST', body: anyBody, cors: true, oauthErrors: true },
    (ctx): Promise<Response> => answerClientCredentials(ctx, jwtSettings, settings),
  )
}
