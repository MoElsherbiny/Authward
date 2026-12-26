import { type AuthContext, type AuthPlugin, AuthwardError } from '@authward/core'
import { createDeliverer, type Deliverer } from './deliver'
import { type WebhookDeliveryRoutes, webhookDeliveryRoutes } from './delivery-routes'
import { type WebhookEndpointRoutes, webhookEndpointRoutes } from './endpoint-routes'
import { WEBHOOK_ERROR_CODES } from './errors'
import { PREVIOUS_SECRET_COLUMN, SECRET_COLUMN } from './rows'
import { webhooksSchema } from './schema'
import { resolveWebhooks } from './settings'
import type { WebhooksOptions } from './types'

/** Every route of the `webhooks` plugin. All are server only. */
export type WebhooksEndpoints = WebhookEndpointRoutes & WebhookDeliveryRoutes

/**
 * Sends signed auth events to your endpoints, the Standard Webhooks way: one request per
 * event, an HMAC-SHA-256 signature over its id, timestamp and body, retries with backoff, a
 * dead-letter state and replay. A slow or failing endpoint never slows sign-in down. On a
 * serverless host, set `advanced.waitUntil` so deliveries finish after the response.
 * @example
 * plugins: [webhooks()]
 */
export function webhooks(options: WebhooksOptions = {}): AuthPlugin<WebhooksEndpoints> {
  const settings = resolveWebhooks(options)
  // By store: a call can get a copy of the context, and all of them share the store.
  const deliverers = new WeakMap<AuthContext['store'], Deliverer>()
  const forContext = (context: AuthContext | undefined): Deliverer => {
    if (!context) throw new AuthwardError('INTERNAL_ERROR', { message: 'webhooks: not started.' })
    let deliverer = deliverers.get(context.store)
    if (!deliverer) {
      deliverer = createDeliverer(context, settings)
      deliverers.set(context.store, deliverer)
    }
    return deliverer
  }
  return {
    id: 'webhooks',
    schema: webhooksSchema,
    sealed: [SECRET_COLUMN, PREVIOUS_SECRET_COLUMN],
    $ERROR_CODES: WEBHOOK_ERROR_CODES,
    endpoints: { ...webhookEndpointRoutes(settings), ...webhookDeliveryRoutes(forContext) },
    async onEvent(event, context) {
      if (context) await forContext(context).enqueue(event)
    },
  }
}
