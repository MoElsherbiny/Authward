import type { AuthContext } from '@authward/core'
import { reportWebhook } from './report'
import { ENDPOINT_MODEL, type EndpointRow } from './rows'

/** Counts deliveries that ran out of retries, and turns an endpoint off after too many in a row. */
export async function countFailure(
  context: AuthContext,
  endpoint: EndpointRow,
  disableAfter: number | null,
): Promise<void> {
  const { store } = context
  const enabled = [
    { field: 'id', value: endpoint.id },
    { field: 'enabled', value: true },
  ]
  await store.increment(ENDPOINT_MODEL, enabled, 'failures', 1)
  if (disableAfter === null) return
  // Only one of several workers changes the row, so the event goes out once.
  const turnedOff = await store.updateMany(
    ENDPOINT_MODEL,
    [...enabled, { field: 'failures', operator: 'gte', value: disableAfter }],
    { enabled: false, disabledReason: 'failing' },
  )
  if (turnedOff === 0) return
  context.logger.warn('webhooks: an endpoint was turned off after too many failed deliveries', {
    endpointId: endpoint.id,
  })
  await reportWebhook({ context }, 'webhook.endpoint-disabled', endpoint)
}

/** A delivery got through, so earlier failures no longer count. */
export async function countSuccess(context: AuthContext, endpoint: EndpointRow): Promise<void> {
  if (endpoint.failures > 0)
    await context.store.updateMany(ENDPOINT_MODEL, [{ field: 'id', value: endpoint.id }], {
      failures: 0,
    })
}
