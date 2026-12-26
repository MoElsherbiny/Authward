import type { Entitlements } from './types'

/**
 * Whether the plan includes a feature.
 * @example
 * const access = await auth.api.stripeEntitlements({ body: { organizationId } })
 * if (!hasFeature(access, 'export')) return new Response('Upgrade to export', { status: 402 })
 */
export function hasFeature(
  access: Pick<Entitlements, 'active' | 'features'>,
  feature: string,
): boolean {
  return access.active && access.features.includes(feature)
}

/**
 * Whether one more is within the plan's limit, given how many there are. A name the plan has no
 * entry for allows none, and `null` in the plan is no limit.
 */
export function withinLimit(
  access: Pick<Entitlements, 'active' | 'limits'>,
  name: string,
  current: number,
): boolean {
  if (!(access.active && Object.hasOwn(access.limits, name))) return false
  const limit = access.limits[name]
  return limit === null || (limit !== undefined && current < limit)
}
