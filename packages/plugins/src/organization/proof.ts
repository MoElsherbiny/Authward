import {
  AuthwardError,
  type EndpointContext,
  type SessionData,
  steppedUpWithin,
} from '@authward/core'
import { pluginError } from '../shared/errors'
import type { ResolvedOrganization } from './settings'
import type { OrganizationSettings } from './types'

/**
 * For actions that can't be undone or that open the organization up: a recent sign-in, or a
 * recent second-factor check when `stepUpWithin` is set. A stolen old session has neither.
 * @throws AuthwardError SESSION_NOT_FRESH or STEP_UP_REQUIRED
 */
export async function requireProof(
  ctx: EndpointContext,
  settings: ResolvedOrganization,
  { session }: SessionData,
): Promise<void> {
  if (settings.stepUpWithin !== false) {
    if (!(await steppedUpWithin(ctx, session.id, settings.stepUpWithin)))
      throw pluginError('STEP_UP_REQUIRED')
    return
  }
  const age = (ctx.context.now().getTime() - session.createdAt.getTime()) / 1000
  if (age > ctx.context.resolved.session.freshAge) throw new AuthwardError('SESSION_NOT_FRESH')
}

/** Whether new security settings let in someone the old ones kept out. */
export function weakens(old: OrganizationSettings | null, next: OrganizationSettings): boolean {
  if (!old) return false
  const dropped = (field: 'requireTwoFactor' | 'requireSso'): boolean =>
    old[field] === true && next[field] !== true
  if (dropped('requireTwoFactor') || dropped('requireSso')) return true
  if (old.maxSessionAge !== undefined && (next.maxSessionAge ?? Infinity) > old.maxSessionAge)
    return true
  const before = old.ipAllowList ?? []
  const after = next.ipAllowList ?? []
  if (before.length === 0) return false
  return after.length === 0 || after.some((range) => !before.includes(range))
}
