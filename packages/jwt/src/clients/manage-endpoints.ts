import {
  AuthwardError,
  createEndpoint,
  type EmitContext,
  type Endpoint,
  emitEvent,
  type StandardSchemaV1,
} from '@authward/core'
import { findResource } from '../resources'
import { replaceSecret } from '../secrets'
import {
  type ClientIdBody,
  type CreateClientBody,
  clientIdBody,
  createClientBody,
  type RotateSecretBody,
  rotateSecretBody,
  type UpdateClientBody,
  updateClientBody,
} from './schemas'
import { CLIENT_MODEL, newClientId, newSecret, requireClient, toPublicClient } from './service'
import type {
  CreatedOAuthClient,
  OAuthClientRow,
  PublicOAuthClient,
  ResolvedClientCredentials,
} from './types'

type Post<P extends string, B, R> = Endpoint<P, 'POST', StandardSchemaV1<B>, undefined, R, true>
type Get<P extends string, R> = Endpoint<P, 'GET', undefined, undefined, R, true>

/** Server-only routes that manage OAuth clients. None of them exist over HTTP. */
export type ClientManageEndpoints = {
  readonly createOAuthClient: Post<'/oauth2/client/create', CreateClientBody, CreatedOAuthClient>
  readonly updateOAuthClient: Post<'/oauth2/client/update', UpdateClientBody, PublicOAuthClient>
  readonly rotateOAuthClientSecret: Post<
    '/oauth2/client/rotate-secret',
    RotateSecretBody,
    CreatedOAuthClient
  >
  readonly deleteOAuthClient: Post<'/oauth2/client/delete', ClientIdBody, { status: boolean }>
  readonly listOAuthClients: Get<'/oauth2/client/list', { clients: PublicOAuthClient[] }>
}

function checkScopes(settings: ResolvedClientCredentials, scopes: readonly string[]): string[] {
  const unknown = scopes.filter((scope) => !settings.scopes.has(scope))
  if (unknown.length > 0)
    throw new AuthwardError('VALIDATION_ERROR', {
      message: `These scopes are not in the clientCredentials scopes option: ${unknown.join(', ')}.`,
    })
  return [...new Set(scopes)]
}

function checkResources(settings: ResolvedClientCredentials, list: readonly string[]): string[] {
  const known = list.map((given) => {
    const resource = findResource(settings.resources, given)
    if (resource) return resource
    throw new AuthwardError('VALIDATION_ERROR', {
      message: `"${given}" is not in the clientCredentials resources option.`,
    })
  })
  return [...new Set(known)]
}

function emit(ctx: EmitContext, type: string, clientId: string): Promise<void> {
  return emitEvent(ctx, { type, userId: null, detail: { clientId } })
}

/** Create, update, rotate, delete and list OAuth clients, for your server and admin tools. */
export function clientManageEndpoints(settings: ResolvedClientCredentials): ClientManageEndpoints {
  return {
    /**
     * Server only: registers a machine client for the client credentials grant. The secret is shown
     * once.
     */
    createOAuthClient: createEndpoint(
      '/oauth2/client/create',
      { method: 'POST', body: createClientBody, serverOnly: true },
      async (ctx): Promise<CreatedOAuthClient> => {
        const { store } = ctx.context
        if ((await store.count(CLIENT_MODEL, [])) >= settings.maximumClients)
          throw new AuthwardError('FORBIDDEN', { message: 'The client limit is reached.' })
        const { secret, hash } = await newSecret()
        const { expiresIn } = ctx.body
        const row = await store.create<OAuthClientRow>(CLIENT_MODEL, {
          name: ctx.body.name,
          clientId: newClientId(),
          secretHash: hash,
          scopes: checkScopes(settings, ctx.body.scopes ?? []),
          resources: checkResources(settings, ctx.body.resources ?? []),
          disabled: false,
          expiresAt: expiresIn ? new Date(ctx.context.now().getTime() + expiresIn * 1000) : null,
          lastUsedAt: null,
        })
        if (!row)
          throw new AuthwardError('INTERNAL_ERROR', { message: 'The client was not saved.' })
        await emit(ctx, 'oauth-client.created', row.clientId)
        return { client: toPublicClient(row), clientSecret: secret }
      },
    ),
    /** Server only: changes a machine client's name, scopes, APIs or whether it works. */
    updateOAuthClient: createEndpoint(
      '/oauth2/client/update',
      { method: 'POST', body: updateClientBody, serverOnly: true },
      async (ctx): Promise<PublicOAuthClient> => {
        const { clientId, name, scopes, resources, disabled } = ctx.body
        const row = await requireClient(ctx.context, clientId)
        const update = {
          ...(name === undefined ? {} : { name }),
          ...(scopes === undefined ? {} : { scopes: checkScopes(settings, scopes) }),
          ...(resources === undefined ? {} : { resources: checkResources(settings, resources) }),
          ...(disabled === undefined ? {} : { disabled }),
        }
        const where = [{ field: 'id', value: row.id }]
        const updated = await ctx.context.store.update<OAuthClientRow>(CLIENT_MODEL, where, update)
        await emit(ctx, 'oauth-client.updated', clientId)
        return toPublicClient(updated ?? row)
      },
    ),
    /**
     * Server only: gives a machine client a new secret. With `overlap`, the old one keeps
     * working for that many seconds.
     */
    rotateOAuthClientSecret: createEndpoint(
      '/oauth2/client/rotate-secret',
      { method: 'POST', body: rotateSecretBody, serverOnly: true },
      async (ctx): Promise<CreatedOAuthClient> => {
        const row = await requireClient(ctx.context, ctx.body.clientId)
        const { secret, hash } = await newSecret()
        const where = [{ field: 'id', value: row.id }]
        const updated = await ctx.context.store.update<OAuthClientRow>(CLIENT_MODEL, where, {
          ...replaceSecret(row, hash, ctx.body.overlap ?? 0, ctx.context.now()),
        })
        await emit(ctx, 'oauth-client.secret-rotated', row.clientId)
        return { client: toPublicClient(updated ?? row), clientSecret: secret }
      },
    ),
    /** Server only: deletes a machine client. */
    deleteOAuthClient: createEndpoint(
      '/oauth2/client/delete',
      { method: 'POST', body: clientIdBody, serverOnly: true },
      async (ctx): Promise<{ status: boolean }> => {
        const row = await requireClient(ctx.context, ctx.body.clientId)
        await ctx.context.store.delete(CLIENT_MODEL, [{ field: 'id', value: row.id }])
        await emit(ctx, 'oauth-client.deleted', row.clientId)
        return { status: true }
      },
    ),
    /** Server only: lists machine clients, without secrets. */
    listOAuthClients: createEndpoint(
      '/oauth2/client/list',
      { method: 'GET', serverOnly: true },
      async (ctx): Promise<{ clients: PublicOAuthClient[] }> => {
        const rows = await ctx.context.store.findMany<OAuthClientRow>(CLIENT_MODEL, {
          sortBy: { field: 'createdAt', direction: 'desc' },
          limit: settings.maximumClients,
        })
        return { clients: rows.map(toPublicClient) }
      },
    ),
  }
}
