import { stripeError } from './errors'
import type { StripePlan } from './types'

/** A plan with one of its prices. */
export interface PlanPrice {
  readonly plan: StripePlan
  readonly interval: string
  readonly priceId: string
}

/**
 * The plan and price someone asked for by name.
 * @throws AuthwardError STRIPE_UNKNOWN_PLAN
 */
export function priceOf(
  plans: readonly StripePlan[],
  name: string,
  interval: string | undefined,
): PlanPrice {
  const plan = plans.find((candidate) => candidate.name === name)
  const wanted = interval ?? Object.keys(plan?.prices ?? {})[0] ?? ''
  const priceId = plan && Object.hasOwn(plan.prices, wanted) ? plan.prices[wanted] : undefined
  if (!plan || !priceId) throw stripeError('STRIPE_UNKNOWN_PLAN')
  return { plan, interval: wanted, priceId }
}

/** The plan a price belongs to, or `null` for a price that isn't in the options. */
export function planOfPrice(
  plans: readonly StripePlan[],
  priceId: string | null,
): PlanPrice | null {
  for (const plan of plans)
    for (const [interval, id] of Object.entries(plan.prices))
      if (id === priceId) return { plan, interval, priceId: id }
  return null
}

/** The plan with this name, or `undefined`. */
export const planNamed = (
  plans: readonly StripePlan[],
  name: string | null,
): StripePlan | undefined => plans.find((plan) => plan.name === name)
