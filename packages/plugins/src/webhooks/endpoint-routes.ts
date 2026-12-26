import { createEndpoint, seal } from '@authward/core'
import type { Get, Post, Status } from '../shared/endpoint-types'
import {
  type CreateWebhookEndpointBody,
  createBody,
  idBody,
  scopeQuery,
  type UpdateWebhookEndpointBody,
  updateBody,
  type WebhookEndpointIdBody,
  type WebhookScopeQuery,
} from './endpoint-inputs'
import { webhookError } from './errors'
import { reportWebhook } from './report'
import {
  DELIVERY_MODEL,
  ENDPOINT_MODEL,
  type EndpointRow,
  publicEndpoint,
  SECRET_PURPOSE,
  validEvents,
} from './rows'
import { endpointIn, endpointsOf, type Scope } from './scope'
import { type ResolvedWebhooks, urlAllowed } from './settings'
import { newWebhookSecret } from './signing'
import type { WebhookEndpoint } from './types'

const DAY = 86_400_000

/** A new secret. Show it once: it is stored encrypted and never returned again. */
export interface WebhookSecret {
  readonly secret: string
  readonly endpoint: WebhookEndpoint
}

/** The routes that manage endpoints. Server only: guard them with your own admin checks. */
export type WebhookEndpointRoutes = {
  readonly createWebhookEndpoint: Post<
    '/webhooks/endpoints',
    CreateWebhookEndpointBody,
    WebhookSecret,
    true
  >
  readonly listWebhookEndpoints: Get<
    '/webhooks/endpoints',
    WebhookScopeQuery,
    WebhookEndpoint[],
    true
  >
  readonly updateWebhookEndpoint: Post<
    '/webhooks/endpoints/update',
    UpdateWebhookEndpointBody,
    WebhookEndpoint,
    true
  >
  readonly deleteWebhookEndpoint: Post<
    '/webhooks/endpoints/delete',
    WebhookEndpointIdBody,
    Status,
    true
  >
  readonly rotateWebhookSecret: Post<
    '/webhooks/endpoints/rotate-secret',
    WebhookEndpointIdBody,
    WebhookSecret,
    true
  >
}

const scopeOf = (value: { readonly organizationId?: string | undefined }): Scope =>
  value.organizationId ?? null

function checked(
  settings: ResolvedWebhooks,
  url: string | undefined,
  list: string[] | undefined,
): void {
  if (url !== undefined && !urlAllowed(settings, url)) throw webhookError('WEBHOOK_URL_NOT_ALLOWED')
  if (list !== undefined && !validEvents(list)) throw webhookError('WEBHOOK_INVALID_EVENTS')
}

async function newSecret(
  context: Parameters<typeof seal>[0],
): Promise<{ secret: string; sealed: string }> {
  const secret = newWebhookSecret()
  return { secret, sealed: await seal(context, SECRET_PURPOSE, secret) }
}

/** Builds {@link WebhookEndpointRoutes}. */
export function webhookEndpointRoutes(settings: ResolvedWebhooks): WebhookEndpointRoutes {
  /** Server only: adds a webhook endpoint for chosen events. The signing secret is shown once. */
  const createWebhookEndpoint: WebhookEndpointRoutes['createWebhookEndpoint'] = createEndpoint(
    '/webhooks/endpoints',
    { method: 'POST', body: createBody, serverOnly: true },
    async (ctx): Promise<WebhookSecret> => {
      const { context, body } = ctx
      checked(settings, body.url, body.events)
      const scope = scopeOf(body)
      if ((await endpointsOf(context, scope)).length >= settings.maximumEndpoints)
        throw webhookError('WEBHOOK_LIMIT_REACHED')
      const { secret, sealed } = await newSecret(context)
      const row = await context.store.create<EndpointRow>(ENDPOINT_MODEL, {
        organizationId: scope,
        url: body.url,
        events: [...new Set(body.events)],
        description: body.description ?? null,
        enabled: true,
        secret: sealed,
        secretStart: secret.slice(0, 12),
        previousSecret: null,
        previousSecretExpiresAt: null,
        failures: 0,
        disabledReason: null,
      })
      if (!row) throw webhookError('WEBHOOK_NOT_FOUND')
      await reportWebhook(ctx, 'webhook.endpoint-created', row, body)
      return { secret, endpoint: publicEndpoint(row) }
    },
  )

  /** Server only: lists webhook endpoints, without secrets. */
  const listWebhookEndpoints: WebhookEndpointRoutes['listWebhookEndpoints'] = createEndpoint(
    '/webhooks/endpoints',
    { method: 'GET', query: scopeQuery, serverOnly: true },
    async (ctx): Promise<WebhookEndpoint[]> =>
      (await endpointsOf(ctx.context, scopeOf(ctx.query))).map(publicEndpoint),
  )

  /** Server only: changes an endpoint's address, events or state. */
  const updateWebhookEndpoint: WebhookEndpointRoutes['updateWebhookEndpoint'] = createEndpoint(
    '/webhooks/endpoints/update',
    { method: 'POST', body: updateBody, serverOnly: true },
    async (ctx): Promise<WebhookEndpoint> => {
      const { context, body } = ctx
      const row = await endpointIn(context, body.id, scopeOf(body))
      checked(settings, body.url, body.events)
      const update: Record<string, unknown> = {}
      if (body.url !== undefined) update.url = body.url
      if (body.events !== undefined) update.events = [...new Set(body.events)]
      if (body.description !== undefined) update.description = body.description
      if (body.enabled !== undefined) {
        update.enabled = body.enabled
        update.disabledReason = null
        update.failures = 0
      }
      const saved = await context.store.update<EndpointRow>(
        ENDPOINT_MODEL,
        [{ field: 'id', value: row.id }],
        update,
      )
      if (!saved) throw webhookError('WEBHOOK_NOT_FOUND')
      const changed = (['url', 'events', 'description', 'enabled'] as const).filter(
        (name) => body[name] !== undefined,
      )
      await reportWebhook(ctx, 'webhook.endpoint-updated', saved, {
        actorId: body.actorId,
        changed,
      })
      return publicEndpoint(saved)
    },
  )

  /** Server only: deletes a webhook endpoint. */
  const deleteWebhookEndpoint: WebhookEndpointRoutes['deleteWebhookEndpoint'] = createEndpoint(
    '/webhooks/endpoints/delete',
    { method: 'POST', body: idBody, serverOnly: true },
    async (ctx): Promise<Status> => {
      const row = await endpointIn(ctx.context, ctx.body.id, scopeOf(ctx.body))
      const { store } = ctx.context
      await store.deleteMany(DELIVERY_MODEL, [{ field: 'endpointId', value: row.id }])
      await store.delete(ENDPOINT_MODEL, [{ field: 'id', value: row.id }])
      await reportWebhook(ctx, 'webhook.endpoint-deleted', row, ctx.body)
      return { status: true }
    },
  )

  /** Server only: gives an endpoint a new signing secret. */
  const rotateWebhookSecret: WebhookEndpointRoutes['rotateWebhookSecret'] = createEndpoint(
    '/webhooks/endpoints/rotate-secret',
    { method: 'POST', body: idBody, serverOnly: true },
    async (ctx): Promise<WebhookSecret> => {
      const { context } = ctx
      const row = await endpointIn(context, ctx.body.id, scopeOf(ctx.body))
      const { secret, sealed } = await newSecret(context)
      // The old secret keeps signing for a day, so receivers can switch without dropping events.
      const saved = await context.store.update<EndpointRow>(
        ENDPOINT_MODEL,
        [{ field: 'id', value: row.id }],
        {
          secret: sealed,
          secretStart: secret.slice(0, 12),
          previousSecret: row.secret,
          previousSecretExpiresAt: new Date(context.now().getTime() + DAY),
        },
      )
      if (!saved) throw webhookError('WEBHOOK_NOT_FOUND')
      await reportWebhook(ctx, 'webhook.secret-rotated', saved, ctx.body)
      return { secret, endpoint: publicEndpoint(saved) }
    },
  )

  return {
    createWebhookEndpoint,
    listWebhookEndpoints,
    updateWebhookEndpoint,
    deleteWebhookEndpoint,
    rotateWebhookSecret,
  }
}
