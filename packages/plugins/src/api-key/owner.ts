import {
  AuthwardError,
  type EndpointContext,
  isAuthwardError,
  requireSession,
} from '@authward/core'
import { organizationSettings } from '../organization/registry'
import { requirePermission } from '../organization/service'
import { apiKeyError } from './errors'
import { findKeyById } from './service'
import type { ApiKeyRow } from './types'

type Action = 'create' | 'read' | 'update' | 'delete'

/** Checks that the signed-in member may do this with their organization's keys. */
export async function requireOrganizationKeys(
  ctx: EndpointContext,
  organizationId: string,
  action: Action,
): Promise<{ role: string }> {
  if (!ctx.context.schema.organization) throw new AuthwardError('FEATURE_DISABLED')
  const settings = organizationSettings(ctx.context)
  const { member } = await requirePermission(ctx, settings, organizationId, `api-key:${action}`)
  return { role: member.role }
}

/**
 * The key with this id and the caller's role in its organization (or `null` for personal keys).
 * Any other key looks the same as a missing one.
 * @throws AuthwardError API_KEY_NOT_FOUND or PERMISSION_DENIED
 */
export async function reachableKeyAccess(
  ctx: EndpointContext,
  id: string,
  action: Action,
): Promise<{ readonly row: ApiKeyRow; readonly role: string | null }> {
  const { user } = await requireSession(ctx)
  const row = await findKeyById(ctx.context, id)
  if (row.userId === user.id) return { row, role: null }
  if (!row.organizationId) throw apiKeyError('API_KEY_NOT_FOUND')
  try {
    const { role } = await requireOrganizationKeys(ctx, row.organizationId, action)
    return { row, role }
  } catch (error) {
    const outsider = isAuthwardError(error) && error.code === 'ORGANIZATION_NOT_FOUND'
    throw outsider ? apiKeyError('API_KEY_NOT_FOUND') : error
  }
}

/**
 * The key with this id, when it is the signed-in user's own or belongs to an organization
 * where they may do this. Any other key looks the same as a missing one.
 * @throws AuthwardError API_KEY_NOT_FOUND or PERMISSION_DENIED
 */
export async function reachableKey(
  ctx: EndpointContext,
  id: string,
  action: Action,
): Promise<ApiKeyRow> {
  return (await reachableKeyAccess(ctx, id, action)).row
}
