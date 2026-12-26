import { type EmitContext, emitEvent } from '@authward/core'
import type { EndpointRow } from './rows'

/** The host alone: a webhook URL can carry a secret in its path or query. */
function hostOf(url: string): string | null {
  try {
    return new URL(url).host
  } catch {
    return null
  }
}

/** Emits an event about an endpoint, with who did it when the caller said so. */
export async function reportWebhook(
  ctx: EmitContext,
  type:
    | 'webhook.endpoint-created'
    | 'webhook.endpoint-updated'
    | 'webhook.endpoint-deleted'
    | 'webhook.endpoint-disabled'
    | 'webhook.secret-rotated'
    | 'webhook.delivery-replayed',
  endpoint: Pick<EndpointRow, 'id' | 'organizationId' | 'url'>,
  extra: {
    readonly actorId?: string | undefined
    readonly changed?: readonly string[]
    readonly deliveryId?: string
  } = {},
): Promise<void> {
  await emitEvent(ctx, {
    type,
    userId: null,
    actorId: extra.actorId ?? null,
    detail: {
      endpointId: endpoint.id,
      organizationId: endpoint.organizationId ?? null,
      host: hostOf(endpoint.url),
      ...(extra.changed ? { changed: extra.changed } : {}),
      ...(extra.deliveryId ? { deliveryId: extra.deliveryId } : {}),
    },
  })
}
