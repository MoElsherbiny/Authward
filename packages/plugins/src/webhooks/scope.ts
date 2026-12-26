import type { AuthContext, Where } from '@authward/core'
import { rowsById } from '../shared/pages'
import { webhookError } from './errors'
import { ENDPOINT_MODEL, type EndpointRow } from './rows'

/** The app's own endpoints have no organization; an organization's have its id. */
export type Scope = string | null

const sameScope = (row: EndpointRow, scope: Scope): boolean =>
  (row.organizationId ?? null) === scope

/** The endpoints of one scope, oldest first. Other scopes' endpoints are never read. */
export async function endpointsOf(
  context: AuthContext,
  scope: Scope,
  where: readonly Where[] = [],
): Promise<EndpointRow[]> {
  const found: EndpointRow[] = []
  const mine: Where[] = [{ field: 'organizationId', value: scope }, ...where]
  for await (const rows of rowsById<EndpointRow>(context.store, ENDPOINT_MODEL, mine))
    found.push(...rows)
  return found.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
}

/**
 * Finds an endpoint only inside the scope asked for, so an id from one organization never
 * reaches another organization's endpoint, or the app's.
 */
export async function endpointIn(
  context: AuthContext,
  id: string,
  scope: Scope,
): Promise<EndpointRow> {
  const row = await context.store.findOne<EndpointRow>(ENDPOINT_MODEL, [{ field: 'id', value: id }])
  if (!row || !sameScope(row, scope)) throw webhookError('WEBHOOK_NOT_FOUND')
  return row
}
