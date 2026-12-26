import {
  type AuthContext,
  AuthwardError,
  createEndpoint,
  type Endpoint,
  emitEvent,
  type StandardSchemaV1,
} from '@authward/core'
import { z } from 'zod'
import { signingKey } from '../keys'
import { newOidcClientId } from './clients'
import { type OidcFailure, oidcError, oidcJson } from './oauth'
import type { Provider } from './provider'
import { isAllowedRedirectURI } from './redirect-uri'
import { firstExpiry, makeRoom } from './registrations'
import type { OidcClientRow } from './rows'
import { CLIENTS } from './schema'
import type { ResolvedOidc } from './types'

/** What a client sends to register itself (RFC 7591 §2). Unknown fields are ignored. */
export type RegisterBody = {
  redirect_uris: string[]
  client_name?: string | undefined
  token_endpoint_auth_method?: string | undefined
  grant_types?: string[] | undefined
  response_types?: string[] | undefined
  scope?: string | undefined
  id_token_signed_response_alg?: 'ES256' | 'EdDSA' | 'RS256' | undefined
  post_logout_redirect_uris?: string[] | undefined
}

const uris = z.array(z.string().min(1).max(2000)).max(10)
const registerBody: z.ZodType<RegisterBody, RegisterBody> = z.object({
  redirect_uris: uris.min(1),
  client_name: z.string().trim().min(1).max(100).optional(),
  token_endpoint_auth_method: z.string().max(64).optional(),
  grant_types: z.array(z.string().max(64)).max(5).optional(),
  response_types: z.array(z.string().max(64)).max(5).optional(),
  scope: z.string().max(1000).optional(),
  id_token_signed_response_alg: z.enum(['ES256', 'EdDSA', 'RS256']).optional(),
  post_logout_redirect_uris: uris.optional(),
})
/** The body is checked by hand, so every mistake gets an RFC 7591 error. */
const anyBody: z.ZodUnknown = z.unknown()

/** `POST /oidc/register`: dynamic client registration, when `dynamicRegistration` is set. */
export type RegisterEndpoint = Endpoint<
  '/oidc/register',
  'POST',
  StandardSchemaV1<unknown>,
  undefined,
  Response
>

const GRANTS = ['authorization_code', 'refresh_token']

interface Registration {
  readonly name: string
  readonly redirectURIs: string[]
  readonly postLogoutRedirectURIs: string[]
  readonly scopes: string[]
  readonly grants: string[]
  readonly idTokenAlgorithm: RegisterBody['id_token_signed_response_alg'] | null
}

const refuse = (description: string): OidcFailure => ({
  error: 'invalid_client_metadata',
  description,
})

function scopesFor(body: RegisterBody, allowed: ReadonlySet<string>): string[] | OidcFailure {
  const grants = body.grant_types ?? ['authorization_code']
  const asked = body.scope ? [...new Set(body.scope.split(' ').filter(Boolean))] : [...allowed]
  if (asked.length === 0 || asked.some((scope) => !allowed.has(scope)))
    return refuse('scope holds a scope that self-registered apps may not use.')
  // A refresh token comes only with offline_access, so a client without the refresh_token
  // grant never gets that scope.
  const scopes = grants.includes('refresh_token')
    ? asked
    : asked.filter((scope) => scope !== 'offline_access')
  return scopes.length > 0 ? scopes : refuse('offline_access needs the refresh_token grant.')
}

function readRegistration(
  input: unknown,
  settings: ResolvedOidc,
  allowed: ReadonlySet<string>,
): Registration | OidcFailure {
  const parsed = registerBody.safeParse(input)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return refuse(`${issue?.path.join('.') || 'The body'} is not valid. Send a JSON object.`)
  }
  const body = parsed.data
  if ((body.token_endpoint_auth_method ?? 'none') !== 'none')
    return refuse('Only public clients may register: token_endpoint_auth_method must be none.')
  const grants = body.grant_types ?? ['authorization_code']
  if (!grants.includes('authorization_code') || grants.some((grant) => !GRANTS.includes(grant)))
    return refuse('grant_types may only hold authorization_code and refresh_token.')
  if (body.response_types?.some((type) => type !== 'code'))
    return refuse('response_types may only hold code.')
  const scopes = scopesFor(body, allowed)
  if (!Array.isArray(scopes)) return scopes
  // Clients may list several ways back, such as a scheme of their own beside a loopback
  // address. The ones not allowed are left out, and the answer says which were kept.
  const rules = { native: false, appSchemes: settings.appSchemes }
  const keep = (list: readonly string[]) => [
    ...new Set(list.filter((uri) => isAllowedRedirectURI(uri, rules))),
  ]
  const redirectURIs = keep(body.redirect_uris)
  if (redirectURIs.length === 0)
    return {
      error: 'invalid_redirect_uri',
      description: 'Redirect URIs must be https or http on a loopback address.',
    }
  return {
    name: body.client_name ?? 'Unnamed app',
    redirectURIs,
    postLogoutRedirectURIs: keep(body.post_logout_redirect_uris ?? []),
    scopes,
    grants,
    idTokenAlgorithm: body.id_token_signed_response_alg ?? null,
  }
}

async function save(context: AuthContext, request: Registration): Promise<OidcClientRow> {
  const { name, redirectURIs, postLogoutRedirectURIs, scopes, idTokenAlgorithm } = request
  const row = await context.store.create<OidcClientRow>(CLIENTS, {
    ...{ name, redirectURIs, postLogoutRedirectURIs, scopes, idTokenAlgorithm },
    clientId: newOidcClientId(),
    secretHash: null,
    skipConsent: false,
    origin: 'dynamic',
    disabled: false,
    expiresAt: firstExpiry(context),
  })
  if (!row) throw new AuthwardError('INTERNAL_ERROR', { message: 'The client was not saved.' })
  return row
}

/**
 * Lets an app register itself, as older MCP clients and AI agents do. It always becomes a
 * public client with https or loopback redirect URIs, limited scopes, and no consent
 * skipping: the user still decides whether to let it in.
 */
export function registerEndpoint({ jwt, settings }: Provider): RegisterEndpoint {
  return createEndpoint(
    '/oidc/register',
    { method: 'POST', body: anyBody, cors: true, oauthErrors: true },
    async (ctx): Promise<Response> => {
      const allowed = settings.registrationScopes
      if (!allowed) throw new AuthwardError('NOT_FOUND', { message: 'Registration is turned off.' })
      const request = readRegistration(ctx.body, settings, allowed)
      if ('error' in request) return oidcError(request.error, request.description)
      const { name, redirectURIs, scopes } = request
      const { headers } = ctx
      const allow = settings.allowRegistration
      if (allow && (await allow({ name, redirectURIs, scopes, headers })) !== true)
        return oidcError('access_denied', 'This app may not register itself.')
      if (!(await makeRoom(ctx.context, settings)))
        return oidcError('temporarily_unavailable', 'Too many apps are registered.')
      const row = await save(ctx.context, request)
      const alg = request.idTokenAlgorithm ?? jwt.algorithm
      await signingKey(ctx.context, jwt, alg)
      await emitEvent(ctx, {
        type: 'oidc.client-registered',
        userId: null,
        detail: { clientId: row.clientId },
      })
      const body = {
        client_id: row.clientId,
        client_id_issued_at: Math.floor(row.createdAt.getTime() / 1000),
        client_name: name,
        redirect_uris: redirectURIs,
        post_logout_redirect_uris: request.postLogoutRedirectURIs,
        grant_types: request.grants,
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
        id_token_signed_response_alg: alg,
        scope: scopes.join(' '),
      }
      return oidcJson(body, 201)
    },
  )
}
