import type { AuthContext } from '@authward/core'
import type { Billing } from './billing'
import { planNamed } from './plans'
import { byReference, SUBSCRIPTION, type SubscriptionRow } from './rows'
import { syncSubscription } from './sync'
import type { BillingReference, Entitlements, ResolvedStripe } from './types'

const HOUR = 3_600_000
/** Stripe sends a webhook again for three days, so later than that no news is bad news. */
const PATIENCE = 72 * HOUR

const NONE: Entitlements = {
  active: false,
  plan: null,
  status: null,
  trialing: false,
  features: [],
  limits: {},
  seats: 0,
  periodEnd: null,
  cancelAtPeriodEnd: false,
}

function grantsAccess(row: SubscriptionRow, settings: ResolvedStripe, now: Date): boolean {
  if (!planNamed(settings.plans, row.plan)) return false
  const { status } = row
  const allowed =
    status === 'active' || status === 'trialing' || (status === 'past_due' && settings.allowPastDue)
  const end = row.periodEnd ? new Date(row.periodEnd).getTime() : null
  return allowed && (end === null || end + PATIENCE > now.getTime())
}

/** Subscriptions of a user or organization, the newest first. */
export async function subscriptionsOf(
  context: AuthContext,
  reference: BillingReference,
): Promise<SubscriptionRow[]> {
  return context.store.findMany<SubscriptionRow>(SUBSCRIPTION, {
    where: byReference(reference),
    sortBy: { field: 'createdAt', direction: 'desc' },
    limit: 100,
  })
}

/** Asks Stripe again when the paid period is over and no webhook said what came next. */
async function refreshed(billing: Billing, row: SubscriptionRow): Promise<SubscriptionRow> {
  const { context, settings } = billing
  const now = context.now()
  const due = row.periodEnd !== null && new Date(row.periodEnd).getTime() + HOUR < now.getTime()
  if (!(due && grantsAccess(row, settings, now))) return row
  try {
    return (await syncSubscription({ context }, billing, row.stripeSubscriptionId)) ?? row
  } catch (error) {
    context.logger.warn('stripe: a subscription past its period could not be checked', error)
    return row
  }
}

/** The subscription that gives access now, the highest plan first, or `null`. */
export async function currentSubscription(
  billing: Billing,
  reference: BillingReference,
): Promise<SubscriptionRow | null> {
  const { context, settings } = billing
  const stored = await subscriptionsOf(context, reference)
  const rows = await Promise.all(stored.map((row) => refreshed(billing, row)))
  const rank = (row: SubscriptionRow): number =>
    settings.plans.findIndex((plan) => plan.name === row.plan)
  const [best = null] = rows
    .filter((row) => grantsAccess(row, settings, context.now()))
    .sort((a, b) => rank(b) - rank(a))
  return best
}

/** What a user or organization may use right now. */
export async function entitlementsOf(
  billing: Billing,
  reference: BillingReference,
): Promise<Entitlements> {
  const row = await currentSubscription(billing, reference)
  if (!row) return NONE
  const plan = planNamed(billing.settings.plans, row.plan)
  return {
    active: true,
    plan: row.plan,
    status: row.status,
    trialing: row.status === 'trialing',
    features: plan?.features ?? [],
    limits: plan?.limits ?? {},
    seats: row.seats,
    periodEnd: row.periodEnd,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
  }
}
