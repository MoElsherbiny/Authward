import { type AuthContext, createEndpoint, type StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'
import type { Get, Loose, Post } from '../shared/endpoint-types'
import type { Deliverer, DrainResult } from './deliver'
import { webhookError } from './errors'
import { reportWebhook } from './report'
import { DELIVERY_MODEL, type DeliveryRow, publicDelivery } from './rows'
import { endpointIn } from './scope'
import type { WebhookDelivery, WebhookDeliveryStatus } from './types'

const id = z.string().min(1).max(128)
const limit = z
  .union([z.number(), z.string()])
  .transform(Number)
  .pipe(z.number().int().min(1).max(100))

/** Query for `GET /webhooks/deliveries`. Newest first. */
export interface WebhookDeliveriesQuery {
  readonly endpointId: string
  readonly organizationId?: string | undefined
  readonly status?: WebhookDeliveryStatus | undefined
  readonly limit?: number | undefined
}
const listQuery: StandardSchemaV1<Loose<WebhookDeliveriesQuery>, WebhookDeliveriesQuery> = z.object(
  {
    endpointId: id,
    organizationId: id.optional(),
    status: z.enum(['pending', 'succeeded', 'dead']).optional(),
    limit: limit.optional(),
  },
)

/** Body for `POST /webhooks/deliveries/replay`. */
export interface ReplayWebhookDeliveryBody {
  readonly id: string
  readonly organizationId?: string | undefined
  /** The user id of who asked for this, for the audit log. */
  readonly actorId?: string | undefined
}
const replayBody: StandardSchemaV1<ReplayWebhookDeliveryBody> = z.object({
  id,
  organizationId: id.optional(),
  actorId: id.optional(),
})

/** Body for `POST /webhooks/process`. */
export interface ProcessWebhooksBody {
  readonly limit?: number | undefined
}
const processBody: StandardSchemaV1<ProcessWebhooksBody> = z.object({
  limit: z.number().int().min(1).max(100).optional(),
})

/** How many deliveries a run of `processWebhookDeliveries` tried, and whether to run it again. */
export type ProcessedWebhooks = DrainResult

/** The routes for deliveries. Server only. */
export type WebhookDeliveryRoutes = {
  readonly listWebhookDeliveries: Get<
    '/webhooks/deliveries',
    WebhookDeliveriesQuery,
    WebhookDelivery[],
    true
  >
  readonly replayWebhookDelivery: Post<
    '/webhooks/deliveries/replay',
    ReplayWebhookDeliveryBody,
    WebhookDelivery,
    true
  >
  readonly processWebhookDeliveries: Post<
    '/webhooks/process',
    ProcessWebhooksBody,
    ProcessedWebhooks,
    true
  >
}

/** Builds {@link WebhookDeliveryRoutes}. */
export function webhookDeliveryRoutes(
  deliverer: (context: AuthContext | undefined) => Deliverer,
): WebhookDeliveryRoutes {
  /** Server only: lists recent webhook deliveries and their results. */
  const listWebhookDeliveries: WebhookDeliveryRoutes['listWebhookDeliveries'] = createEndpoint(
    '/webhooks/deliveries',
    { method: 'GET', query: listQuery, serverOnly: true },
    async (ctx): Promise<WebhookDelivery[]> => {
      const { context, query } = ctx
      const endpoint = await endpointIn(context, query.endpointId, query.organizationId ?? null)
      const where = [{ field: 'endpointId', value: endpoint.id }]
      if (query.status) where.push({ field: 'status', value: query.status })
      const rows = await context.store.findMany<DeliveryRow>(DELIVERY_MODEL, {
        where,
        limit: query.limit ?? 50,
        sortBy: { field: 'createdAt', direction: 'desc' },
      })
      return rows.map(publicDelivery)
    },
  )

  /** Server only: sends a delivery again. */
  const replayWebhookDelivery: WebhookDeliveryRoutes['replayWebhookDelivery'] = createEndpoint(
    '/webhooks/deliveries/replay',
    { method: 'POST', body: replayBody, serverOnly: true },
    async (ctx): Promise<WebhookDelivery> => {
      const { context, body } = ctx
      const byId = [{ field: 'id', value: body.id }]
      const row = await context.store.findOne<DeliveryRow>(DELIVERY_MODEL, byId)
      if (!row) throw webhookError('WEBHOOK_NOT_FOUND')
      const endpoint = await endpointIn(context, row.endpointId, body.organizationId ?? null)
      if (row.leaseUntil && new Date(row.leaseUntil) > context.now())
        throw webhookError('WEBHOOK_DELIVERY_IN_PROGRESS')
      // Sent again with the same id, so a receiver that already handled it can skip it. A worker
      // that takes the row meanwhile raises `attempts`, and then this changes nothing.
      const update = {
        status: 'pending' as const,
        attempts: 0,
        nextAttemptAt: context.now(),
        leaseUntil: null,
        lastStatus: null,
        lastError: null,
      }
      const unclaimed = [
        ...byId,
        { field: 'status', value: row.status },
        { field: 'attempts', value: row.attempts },
      ]
      if ((await context.store.updateMany(DELIVERY_MODEL, unclaimed, update)) === 0)
        throw webhookError('WEBHOOK_DELIVERY_IN_PROGRESS')
      const reset: DeliveryRow = { ...row, ...update }
      void context.background('webhook replay', () => deliverer(context).attempt(reset))
      await reportWebhook(ctx, 'webhook.delivery-replayed', endpoint, {
        actorId: body.actorId,
        deliveryId: row.id,
      })
      return publicDelivery(reset)
    },
  )

  /** Server only: sends deliveries that are due, for a cron job or queue. */
  const processWebhookDeliveries: WebhookDeliveryRoutes['processWebhookDeliveries'] =
    createEndpoint(
      '/webhooks/process',
      { method: 'POST', body: processBody, serverOnly: true },
      (ctx): Promise<ProcessedWebhooks> => deliverer(ctx.context).processDue(ctx.body.limit ?? 50),
    )

  return { listWebhookDeliveries, replayWebhookDelivery, processWebhookDeliveries }
}
