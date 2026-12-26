import {
  type AuthContext,
  AuthwardError,
  createEndpoint,
  type EmitContext,
  type Endpoint,
  emitEvent,
  type StandardSchemaV1,
} from '@authward/core'
import { signingKey } from '../keys'
import { replaceSecret } from '../secrets'
import { checkTogether, clientColumns } from './client-checks'
import {
  type CreateOidcClientBody,
  createOidcClientBody,
  type OidcClientIdBody,
  oidcClientIdBody,
  type RotateOidcSecretBody,
  rotateOidcSecretBody,
  type UpdateOidcClientBody,
  updateOidcClientBody,
} from './client-schemas'
import {
  cutOff,
  isConfidential,
  newOidcClientId,
  newOidcSecret,
  toPublicOidcClient,
} from './clients'
import type { Provider } from './provider'
import type { OidcClientRow } from './rows'
import { CLIENTS } from './schema'
import type { CreatedOidcClient, PublicOidcClient } from './types'

type Post<P extends string, B, R> = Endpoint<P, 'POST', StandardSchemaV1<B>, undefined, R, true>
type Get<P extends string, R> = Endpoint<P, 'GET', undefined, undefined, R, true>

/** Server-only routes that manage provider clients. None of them exist over HTTP. */
export type OidcClientEndpoints = {
  readonly createOidcClient: Post<'/oidc/client/create', CreateOidcClientBody, CreatedOidcClient>
  readonly updateOidcClient: Post<'/oidc/client/update', UpdateOidcClientBody, PublicOidcClient>
  readonly rotateOidcClientSecret: Post<
    '/oidc/client/rotate-secret',
    RotateOidcSecretBody,
    CreatedOidcClient
  >
  readonly deleteOidcClient: Post<'/oidc/client/delete', OidcClientIdBody, { status: boolean }>
  readonly listOidcClients: Get<'/oidc/client/list', { clients: PublicOidcClient[] }>
}

async function requireOidcClient(context: AuthContext, clientId: string): Promise<OidcClientRow> {
  const row = await context.store.findOne<OidcClientRow>(CLIENTS, [
    { field: 'clientId', value: clientId },
  ])
  if (!row) throw new AuthwardError('NOT_FOUND', { message: 'No client has this id.' })
  return row
}

/** What every event about a client says. */
const about = (clientId: string) => ({ userId: null, detail: { clientId } })

/** Makes the key for a client's algorithm now, so it is long published when first used. */
async function prepareKey(ctx: EmitContext, provider: Provider, row: OidcClientRow): Promise<void> {
  if (row.idTokenAlgorithm) await signingKey(ctx.context, provider.jwt, row.idTokenAlgorithm)
}

async function create(
  ctx: EmitContext,
  provider: Provider,
  body: CreateOidcClientBody,
): Promise<CreatedOidcClient> {
  const { settings } = provider
  const { store } = ctx.context
  // Self-registered apps are counted apart, so they can never use up this limit.
  const count = await store.count(CLIENTS, [{ field: 'origin', value: 'server' }])
  if (count >= settings.maximumClients)
    throw new AuthwardError('FORBIDDEN', { message: 'The client limit is reached.' })
  const { type, ...fields } = body
  const confidential = type === 'confidential'
  const secret = confidential && !body.jwks ? await newOidcSecret() : null
  const draft = {
    clientId: newOidcClientId(),
    secretHash: secret?.hash ?? null,
    redirectURIs: [],
    scopes: [],
    skipConsent: false,
    origin: 'server',
    disabled: false,
    ...clientColumns(settings, fields, confidential),
  }
  checkTogether(draft as unknown as OidcClientRow)
  const row = await store.create<OidcClientRow>(CLIENTS, draft)
  if (!row) throw new AuthwardError('INTERNAL_ERROR', { message: 'The client was not saved.' })
  await prepareKey(ctx, provider, row)
  await emitEvent(ctx, { type: 'oidc.client-created', ...about(row.clientId) })
  return { client: toPublicOidcClient(row), clientSecret: secret?.secret ?? null }
}

async function update(
  ctx: EmitContext,
  provider: Provider,
  body: UpdateOidcClientBody,
): Promise<PublicOidcClient> {
  const row = await requireOidcClient(ctx.context, body.clientId)
  const confidential = isConfidential(row)
  if (body.jwks && !row.jwks)
    throw new AuthwardError('VALIDATION_ERROR', {
      message: 'Only a client made with jwks can change them.',
    })
  const { clientId: _, ...fields } = body
  const changes = clientColumns(provider.settings, fields, confidential)
  checkTogether({ ...row, ...changes })
  const where = [{ field: 'id', value: row.id }]
  const updated = (await ctx.context.store.update<OidcClientRow>(CLIENTS, where, changes)) ?? row
  if (body.disabled || body.scopes) await cutOff(ctx.context, row.clientId)
  await prepareKey(ctx, provider, updated)
  await emitEvent(ctx, { type: 'oidc.client-updated', ...about(row.clientId) })
  return toPublicOidcClient(updated)
}

async function rotate(ctx: EmitContext, body: RotateOidcSecretBody): Promise<CreatedOidcClient> {
  const row = await requireOidcClient(ctx.context, body.clientId)
  if (!row.secretHash)
    throw new AuthwardError('VALIDATION_ERROR', { message: 'This client has no secret.' })
  const { secret, hash } = await newOidcSecret()
  const updated = await ctx.context.store.update<OidcClientRow>(
    CLIENTS,
    [{ field: 'id', value: row.id }],
    { ...replaceSecret(row, hash, body.overlap ?? 0, ctx.context.now()) },
  )
  await emitEvent(ctx, { type: 'oidc.client-secret-rotated', ...about(row.clientId) })
  return { client: toPublicOidcClient(updated ?? row), clientSecret: secret }
}

/** Create, update, delete and list clients, for your server and admin tools. */
export function oidcClientEndpoints(provider: Provider): OidcClientEndpoints {
  return {
    /** Server only: registers an OpenID Connect client app. */
    createOidcClient: createEndpoint(
      '/oidc/client/create',
      { method: 'POST', body: createOidcClientBody, serverOnly: true },
      (ctx) => create(ctx, provider, ctx.body),
    ),
    /** Server only: changes an OpenID Connect client. Only the fields you send change. */
    updateOidcClient: createEndpoint(
      '/oidc/client/update',
      { method: 'POST', body: updateOidcClientBody, serverOnly: true },
      (ctx) => update(ctx, provider, ctx.body),
    ),
    /**
     * Server only: gives an OpenID Connect client a new secret. With `overlap`, the old one
     * keeps working for that many seconds.
     */
    rotateOidcClientSecret: createEndpoint(
      '/oidc/client/rotate-secret',
      { method: 'POST', body: rotateOidcSecretBody, serverOnly: true },
      (ctx) => rotate(ctx, ctx.body),
    ),
    /** Server only: deletes an OpenID Connect client app. */
    deleteOidcClient: createEndpoint(
      '/oidc/client/delete',
      { method: 'POST', body: oidcClientIdBody, serverOnly: true },
      async (ctx): Promise<{ status: boolean }> => {
        const row = await requireOidcClient(ctx.context, ctx.body.clientId)
        await cutOff(ctx.context, row.clientId)
        await ctx.context.store.delete(CLIENTS, [{ field: 'id', value: row.id }])
        await emitEvent(ctx, { type: 'oidc.client-deleted', ...about(row.clientId) })
        return { status: true }
      },
    ),
    /** Server only: lists OpenID Connect client apps, without secrets. */
    listOidcClients: createEndpoint(
      '/oidc/client/list',
      { method: 'GET', serverOnly: true },
      async (ctx): Promise<{ clients: PublicOidcClient[] }> => {
        const rows = await ctx.context.store.findMany<OidcClientRow>(CLIENTS, {
          sortBy: { field: 'createdAt', direction: 'desc' },
          limit: provider.settings.maximumClients * 2,
        })
        return { clients: rows.map(toPublicOidcClient) }
      },
    ),
  }
}
