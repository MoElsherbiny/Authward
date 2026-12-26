import {
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  emitEvent,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { readDpopKey } from '../dpop-proof'
import { AUTHORIZE_FIELDS, type AuthorizeFields } from './authorize-fields'
import { checkAuthorize } from './authorize-request'
import { authenticateOidcClient, CLIENT_FIELDS } from './client-proof'
import { badField, isForm, oidcError, oidcJson, readFields } from './oauth'
import type { Provider } from './provider'
import { PUSHED_LIFETIME, pushRequest } from './pushed-requests'

const anyBody: z.ZodUnknown = z.unknown()

/** `POST /oidc/par`: a client sends its authorization request ahead of the user (RFC 9126). */
export type PushedRequestEndpoint = Endpoint<
  '/oidc/par',
  'POST',
  StandardSchemaV1<unknown>,
  undefined,
  Response
>

async function push(ctx: EndpointContext, provider: Provider): Promise<Response> {
  if (ctx.request && !isForm(ctx.headers))
    return oidcError('invalid_request', 'Send the request as a form.')
  const proof = readFields(ctx.body, CLIENT_FIELDS, 8192)
  if (!proof.ok) return oidcError('invalid_request', badField(proof.bad))
  const read = readFields(ctx.body, AUTHORIZE_FIELDS)
  if (!read.ok) return oidcError('invalid_request', badField(read.bad))
  if (read.fields.request_uri) return oidcError('invalid_request', 'request_uri can not be pushed.')
  const client = await authenticateOidcClient(ctx, provider.jwt, provider.settings, proof.fields)
  if (!client) {
    await emitEvent(ctx, { type: 'oidc.client-auth-failed', userId: null })
    return oidcError('invalid_client', 'Client authentication failed.')
  }
  const params = await withDpopKey(ctx, read.fields)
  if (!params) return oidcError('invalid_dpop_proof', 'The DPoP proof is wrong or was used.')
  const checked = checkAuthorize(client, params, provider.settings)
  if (!('client' in checked)) return oidcError(checked.error, checked.description)
  const uri = await pushRequest(ctx.context, client.clientId, params)
  return oidcJson({ request_uri: uri, expires_in: PUSHED_LIFETIME }, 201)
}

/** Ties the code to the key of a `DPoP` header, when the client sent one (RFC 9449 section 10.1). */
async function withDpopKey(
  ctx: EndpointContext,
  fields: AuthorizeFields,
): Promise<AuthorizeFields | null> {
  const proof = await readDpopKey(ctx)
  if (!proof.ok) return null
  if (proof.key === null) return fields
  if (fields.dpop_jkt && fields.dpop_jkt !== proof.key) return null
  return { ...fields, dpop_jkt: proof.key }
}

/**
 * Takes the parameters of an authorization request from the client itself, checks them, and
 * gives back a `request_uri` to send the user's browser with. The browser can't change them.
 */
export function pushedRequestEndpoint(provider: Provider): PushedRequestEndpoint {
  return createEndpoint(
    '/oidc/par',
    { method: 'POST', body: anyBody, cors: true, oauthErrors: true },
    (ctx): Promise<Response> => push(ctx, provider),
  )
}
