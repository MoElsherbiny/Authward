import type { StandardSchemaV1 } from '@authward/core'
import { z } from 'zod'

const id = z.string().min(1).max(128)
const actorId = z.string().min(1).max(255).optional()
const events = z.array(z.string().min(1).max(100)).max(50)
const description = z.string().trim().max(500)

/** Body for `POST /webhooks/endpoints`. Leave out `organizationId` for an app endpoint. */
export interface CreateWebhookEndpointBody {
  readonly url: string
  readonly events: string[]
  readonly organizationId?: string | undefined
  /** The user id of who asked for this, for the audit log. Pass the signed-in admin's. */
  readonly actorId?: string | undefined
  readonly description?: string | undefined
}
export const createBody: StandardSchemaV1<CreateWebhookEndpointBody> = z.object({
  url: z.string().min(1).max(2048),
  events,
  organizationId: id.optional(),
  actorId,
  description: description.optional(),
})

/** Body for the routes that act on one endpoint. */
export interface WebhookEndpointIdBody {
  readonly id: string
  readonly organizationId?: string | undefined
  /** The user id of who asked for this, for the audit log. Pass the signed-in admin's. */
  readonly actorId?: string | undefined
}
export const idBody: StandardSchemaV1<WebhookEndpointIdBody> = z.object({
  id,
  organizationId: id.optional(),
  actorId,
})

/** Body for `POST /webhooks/endpoints/update`. Only the fields given change. */
export interface UpdateWebhookEndpointBody extends WebhookEndpointIdBody {
  readonly url?: string | undefined
  readonly events?: string[] | undefined
  readonly description?: string | null | undefined
  readonly enabled?: boolean | undefined
}
export const updateBody: StandardSchemaV1<UpdateWebhookEndpointBody> = z.object({
  id,
  organizationId: id.optional(),
  actorId,
  url: z.string().min(1).max(2048).optional(),
  events: events.optional(),
  description: description.nullable().optional(),
  enabled: z.boolean().optional(),
})

/** Query for `GET /webhooks/endpoints`. */
export interface WebhookScopeQuery {
  readonly organizationId?: string | undefined
}
export const scopeQuery: StandardSchemaV1<WebhookScopeQuery> = z.object({
  organizationId: id.optional(),
})
