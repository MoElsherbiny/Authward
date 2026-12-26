import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { answerClientCredentials } from '../clients/token-endpoint'
import { readDpopKey } from '../dpop-proof'
import { authenticateOidcClient, CLIENT_FIELDS } from './client-proof'
import { exchangeCode } from './code-grant'
import { badField, isForm, oidcError, oidcJson, readFields } from './oauth'
import type { Provider } from './provider'
import { rotateRefresh } from './refresh-grant'
import { keepRegistration } from './registrations'

const anyBody: z.ZodUnknown = z.unknown()
const FIELDS = [
  'grant_type',
  'code',
  'redirect_uri',
  'code_verifier',
  'refresh_token',
  'scope',
  'resource',
  ...CLIENT_FIELDS,
] as const

/** `POST /oidc/token`: exchanges a code, or rotates a refresh token. */
export type OidcTokenEndpoint = Endpoint<
  '/oidc/token',
  'POST',
  StandardSchemaV1<unknown>,
  undefined,
  Response
>

async function answer(ctx: EndpointContext, provider: Provider): Promise<Response> {
  if (ctx.request && !isForm(ctx.headers))
    return oidcError('invalid_request', 'Send the request as a form.')
  const read = readFields(ctx.body, FIELDS, 8192)
  if (!read.ok) return oidcError('invalid_request', badField(read.bad))
  const { fields } = read
  const { grant_type: grantType } = fields
  if (grantType === 'client_credentials' && provider.machines)
    return answerClientCredentials(ctx, provider.jwt, provider.machines)
  if (!grantType) return oidcError('invalid_request', 'grant_type is required.')
  if (grantType !== 'authorization_code' && grantType !== 'refresh_token')
    return oidcError('unsupported_grant_type', 'This grant type is not supported.')
  const client = await authenticateOidcClient(ctx, provider.jwt, provider.settings, fields)
  if (!client) {
    await emitEvent(ctx, { type: 'oidc.client-auth-failed', userId: null })
    return oidcError('invalid_client', 'Client authentication failed.')
  }
  const proof = await readDpopKey(ctx)
  if (!proof.ok) return oidcError('invalid_dpop_proof', 'The DPoP proof is wrong or was used.')
  const result =
    grantType === 'authorization_code'
      ? await exchangeCode(ctx.context, provider, client, fields, proof.key)
      : await rotateRefresh(ctx, provider, client, fields, proof.key)
  if (!result.ok) return oidcError(result.error, result.description)
  await keepRegistration(ctx.context, provider.settings, client)
  await emitEvent(ctx, {
    type: 'oidc.token-issued',
    userId: result.userId,
    detail: { clientId: client.clientId, grant: grantType },
  })
  return oidcJson(result.body)
}

/**
 * The OpenID Connect token route: trades a code or a refresh token for tokens, and a machine
 * client's secret when `clientCredentials` is on. Every answer has `Cache-Control: no-store`.
 */
export function oidcTokenEndpoint(provider: Provider): OidcTokenEndpoint {
  return createEndpoint(
    '/oidc/token',
    { method: 'POST', body: anyBody, cors: true, oauthErrors: true },
    (ctx): Promise<Response> => answer(ctx, provider),
  )
}
