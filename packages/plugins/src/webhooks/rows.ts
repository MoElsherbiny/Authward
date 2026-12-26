import type { Row, SealedColumn } from '@authward/core'
import type { WebhookDelivery, WebhookDeliveryStatus, WebhookEndpoint } from './types'

export const ENDPOINT_MODEL = 'webhookEndpoint'
export const DELIVERY_MODEL = 'webhookDelivery'
/** The purpose secrets are sealed under. */
export const SECRET_PURPOSE = 'webhook-secret'
/** Where signing secrets are kept, so a secret rotation can move them. */
export const SECRET_COLUMN: SealedColumn = {
  model: ENDPOINT_MODEL,
  field: 'secret',
  purpose: SECRET_PURPOSE,
}
/** The signing secret before the last change, which still signs for a while. */
export const PREVIOUS_SECRET_COLUMN: SealedColumn = { ...SECRET_COLUMN, field: 'previousSecret' }
const EVENT = /^(\*|[a-z0-9-]+(\.[a-z0-9-]+)*(\.\*)?)$/

/** An endpoint as stored. `secret` and `previousSecret` are sealed. */
export interface EndpointRow extends Row {
  id: string
  organizationId: string | null
  url: string
  events: string[]
  description: string | null
  enabled: boolean
  secret: string
  secretStart: string
  previousSecret: string | null
  previousSecretExpiresAt: Date | null
  /** Deliveries in a row that ran out of retries. */
  failures: number
  disabledReason: 'failing' | null
  createdAt: Date
  updatedAt: Date
}

/** A delivery as stored. */
export interface DeliveryRow extends Row {
  id: string
  endpointId: string
  eventType: string
  userId: string | null
  actorId: string | null
  payload: Record<string, unknown>
  status: WebhookDeliveryStatus
  attempts: number
  nextAttemptAt: Date | null
  /** Set while an attempt is running. A worker that dies leaves it to pass. */
  leaseUntil: Date | null
  lastStatus: number | null
  lastError: string | null
  createdAt: Date
  updatedAt: Date
}

/** The endpoint without its secrets. */
export function publicEndpoint(row: EndpointRow): WebhookEndpoint {
  return {
    id: row.id,
    organizationId: row.organizationId ?? null,
    url: row.url,
    events: row.events,
    description: row.description ?? null,
    enabled: row.enabled,
    disabledReason: row.disabledReason ?? null,
    secretStart: row.secretStart,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/** The delivery without its payload. */
export function publicDelivery(row: DeliveryRow): WebhookDelivery {
  return {
    id: row.id,
    endpointId: row.endpointId,
    eventType: row.eventType,
    status: row.status,
    attempts: row.attempts,
    nextAttemptAt: row.nextAttemptAt ?? null,
    lastStatus: row.lastStatus ?? null,
    lastError: row.lastError ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }
}

/** Whether a list of event patterns is well formed: 1 to 50, like `user.created` or `user.*`. */
export function validEvents(events: readonly string[]): boolean {
  return events.length > 0 && events.length <= 50 && events.every((event) => EVENT.test(event))
}

/** Whether an endpoint wants an event type. */
export function wants(events: readonly string[], type: string): boolean {
  return events.some(
    (pattern) =>
      pattern === '*' ||
      pattern === type ||
      (pattern.endsWith('.*') && type.startsWith(pattern.slice(0, -1))),
  )
}
