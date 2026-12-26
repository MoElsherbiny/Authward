import { type AuthContext, type AuthEvent, openColumn, redact } from '@authward/core'
import { type EndpointRow, PREVIOUS_SECRET_COLUMN, SECRET_COLUMN } from './rows'

/** Erasure events whose webhook deliveries must never persist client PII or session ids. */
export const ERASURE_EVENTS: ReadonlySet<string> = new Set(['user.deleted', 'user.erased'])

/** Whether an event carries platform-admin metadata that tenant webhooks must not receive. */
export const isAdminEvent = (event: AuthEvent): boolean => event.type.startsWith('admin.')

/** The organization an event is about, or `null`. */
export function organizationOf(event: AuthEvent): string | null {
  const value = event.detail?.organizationId
  return typeof value === 'string' ? value : null
}

/** Options controlling payload redaction for a specific webhook scope. */
export interface PayloadOptions {
  /** Strip platform-admin actor/session/client metadata for organization-scoped receivers. */
  readonly stripAdminMetadata?: boolean
}

/** What a receiver gets, without the delivery id. */
export function payloadOf(
  event: AuthEvent,
  includeClientInfo: boolean,
  options: PayloadOptions = {},
): Record<string, unknown> {
  const erasure = ERASURE_EVENTS.has(event.type)
  const stripAdmin = options.stripAdminMetadata === true && isAdminEvent(event)
  const detail = event.detail ? (redact(event.detail) as Record<string, unknown>) : {}
  const data: Record<string, unknown> = {
    userId: event.userId ?? null,
    actorId: stripAdmin ? null : (event.actorId ?? null),
    sessionId: erasure || stripAdmin ? null : (event.sessionId ?? null),
    organizationId: organizationOf(event),
    detail,
  }
  if (includeClientInfo && !erasure && !stripAdmin) {
    data.ipAddress = event.ipAddress ?? null
    data.userAgent = event.userAgent ?? null
  }
  return { type: event.type, timestamp: event.at.toISOString(), data }
}

/** The secrets to sign with: the current one, and the one before while it is still accepted. */
export async function secretsOf(
  context: AuthContext,
  endpoint: EndpointRow,
): Promise<string[] | null> {
  const current = await openColumn(context, SECRET_COLUMN, endpoint)
  if (!current) return null
  const expires = endpoint.previousSecretExpiresAt
  const live = endpoint.previousSecret && expires && new Date(expires) > context.now()
  const previous = live ? await openColumn(context, PREVIOUS_SECRET_COLUMN, endpoint) : null
  return previous ? [current, previous] : [current]
}
