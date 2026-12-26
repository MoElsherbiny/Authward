import { planOfPrice } from './plans'
import type { StripePlan, SubscriptionStatus } from './types'

type Row = Readonly<Record<string, unknown>>

const STATUSES: ReadonlySet<string> = new Set<SubscriptionStatus>([
  'incomplete',
  'incomplete_expired',
  'trialing',
  'active',
  'past_due',
  'canceled',
  'unpaid',
  'paused',
])

/** What this plugin keeps of a Stripe subscription. */
export interface Snapshot {
  readonly customerId: string
  readonly itemId: string | null
  readonly priceId: string | null
  readonly plan: string | null
  readonly interval: string | null
  readonly status: SubscriptionStatus
  readonly seats: number
  readonly periodStart: Date | null
  readonly periodEnd: Date | null
  readonly trialStart: Date | null
  readonly trialEnd: Date | null
  readonly cancelAtPeriodEnd: boolean
  readonly endedAt: Date | null
}

const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null

/** An id that may arrive alone or as the whole object. */
export function idOf(value: unknown): string | null {
  if (typeof value === 'string') return value
  return isRow(value) && typeof value.id === 'string' ? value.id : null
}

const dateOf = (value: unknown): Date | null =>
  typeof value === 'number' ? new Date(value * 1000) : null

function itemsOf(subscription: Row): Row[] {
  const list = isRow(subscription.items) ? subscription.items.data : undefined
  return Array.isArray(list) ? list.filter(isRow) : []
}

/** Reads a subscription as Stripe's API returns it, or `null` when it isn't one. */
export function readSubscription(value: Row, plans: readonly StripePlan[]): Snapshot | null {
  const customerId = idOf(value.customer)
  if (!customerId || typeof value.status !== 'string' || !STATUSES.has(value.status)) return null
  const items = itemsOf(value)
  // A subscription can hold add-ons too: the item with one of the plans' prices is the plan.
  const item = items.find((row) => planOfPrice(plans, idOf(row.price))) ?? items[0]
  const priceId = idOf(item?.price)
  const known = planOfPrice(plans, priceId)
  return {
    customerId,
    itemId: idOf(item),
    priceId,
    plan: known?.plan.name ?? null,
    interval: known?.interval ?? null,
    status: value.status as SubscriptionStatus,
    seats: typeof item?.quantity === 'number' ? item.quantity : 1,
    // On the item since API version 2025-03-31, on the subscription before it.
    periodStart: dateOf(item?.current_period_start ?? value.current_period_start),
    periodEnd: dateOf(item?.current_period_end ?? value.current_period_end),
    trialStart: dateOf(value.trial_start),
    trialEnd: dateOf(value.trial_end),
    // `cancel_at` is how newer billing modes and the portal can say the same thing.
    cancelAtPeriodEnd: value.cancel_at_period_end === true || typeof value.cancel_at === 'number',
    endedAt: dateOf(value.ended_at),
  }
}

/** The subscription a webhook event is about, or `null`. */
export function subscriptionOf(type: string, object: Row): string | null {
  if (type.startsWith('customer.subscription.')) return idOf(object)
  if (type.startsWith('checkout.session.')) return idOf(object.subscription)
  if (!type.startsWith('invoice.')) return null
  const parent = isRow(object.parent) ? object.parent.subscription_details : undefined
  return idOf(isRow(parent) ? parent.subscription : object.subscription)
}
