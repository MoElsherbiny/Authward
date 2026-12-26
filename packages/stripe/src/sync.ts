import { type EmitContext, emitEvent } from '@authward/core'
import { apiPath } from './api'
import type { Billing } from './billing'
import { stripeError } from './errors'
import {
  CUSTOMER,
  type CustomerRow,
  isOver,
  isTaken,
  SUBSCRIPTION,
  type SubscriptionRow,
} from './rows'
import { readSubscription, type Snapshot } from './snapshot'

const ROUNDS = 10

const byStripeId = (id: string) => [{ field: 'stripeSubscriptionId', value: id }]

/** An event about a subscription. */
interface SubscriptionEvent {
  readonly type:
    | 'stripe.subscription-started'
    | 'stripe.subscription-changed'
    | 'stripe.subscription-ended'
}

/** What to say about a subscription that went from one state to another, or `null` for nothing. */
function changeOf(
  before: SubscriptionRow | null,
  after: Snapshot,
): SubscriptionEvent['type'] | null {
  if (!before) return isOver(after.status) ? null : 'stripe.subscription-started'
  if (isOver(after.status)) return isOver(before.status) ? null : 'stripe.subscription-ended'
  const same =
    before.status === after.status &&
    before.priceId === after.priceId &&
    before.seats === after.seats &&
    before.cancelAtPeriodEnd === after.cancelAtPeriodEnd
  return same ? null : 'stripe.subscription-changed'
}

async function report(
  ctx: EmitContext,
  before: SubscriptionRow | null,
  row: SubscriptionRow,
): Promise<void> {
  const type = changeOf(before, row)
  if (!type) return
  const { referenceType, referenceId, plan, status, seats, cancelAtPeriodEnd } = row
  const organization = referenceType === 'organization' ? { organizationId: referenceId } : {}
  await emitEvent(ctx, {
    type,
    userId: referenceType === 'user' ? referenceId : null,
    detail: { ...organization, plan, status, seats, cancelAtPeriodEnd },
  })
}

/** Raises the row's version, so an older read still on its way can no longer be stored. */
async function nextVersion(billing: Billing, id: string): Promise<SubscriptionRow | null> {
  const { store } = billing.context
  for (let round = 0; round < ROUNDS; round++) {
    const row = await store.findOne<SubscriptionRow>(SUBSCRIPTION, byStripeId(id))
    if (!row) return null
    const syncVersion = row.syncVersion + 1
    const mine = [...byStripeId(id), { field: 'syncVersion', value: row.syncVersion }]
    if ((await store.updateMany(SUBSCRIPTION, mine, { syncVersion })) === 1)
      return { ...row, syncVersion }
  }
  throw stripeError('STRIPE_EVENT_IN_PROGRESS')
}

async function fetchSnapshot(billing: Billing, id: string): Promise<Snapshot> {
  const answer = await billing.api.get(apiPath`/v1/subscriptions/${id}`)
  const snapshot = readSubscription(answer, billing.settings.plans)
  if (!snapshot) throw stripeError('STRIPE_REQUEST_FAILED')
  return snapshot
}

/** Stores a subscription seen for the first time. `null` when another request was faster. */
async function insert(
  billing: Billing,
  id: string,
): Promise<{ row: SubscriptionRow | null } | null> {
  const { store } = billing.context
  const snapshot = await fetchSnapshot(billing, id)
  const customer = await store.findOne<CustomerRow>(CUSTOMER, [
    { field: 'customerId', value: snapshot.customerId },
  ])
  // Someone else's: the same Stripe account can serve other products.
  if (!customer) return { row: null }
  const { referenceType, referenceId } = customer
  try {
    const row = await store.create<SubscriptionRow>(SUBSCRIPTION, {
      ...snapshot,
      referenceType,
      referenceId,
      stripeSubscriptionId: id,
      syncVersion: 0,
      seatVersion: 0,
    })
    return { row }
  } catch (error) {
    if (isTaken(error)) return null
    throw error
  }
}

/**
 * Copies a subscription from Stripe as it is now. What a webhook says is never stored, because
 * events arrive late, twice and in any order. Each read takes a number first, and only the
 * latest number may write: whichever read starts after the last change is the one that stays.
 * @returns the stored row, or `null` for a subscription of a customer this app doesn't have
 */
export async function syncSubscription(
  ctx: EmitContext,
  billing: Billing,
  id: string,
): Promise<SubscriptionRow | null> {
  const { store } = billing.context
  let before = await nextVersion(billing, id)
  if (!before) {
    const inserted = await insert(billing, id)
    if (inserted) {
      if (inserted.row) await report(ctx, null, inserted.row)
      return inserted.row
    }
    before = await nextVersion(billing, id)
    if (!before) return null
  }
  const snapshot = await fetchSnapshot(billing, id)
  const mine = [...byStripeId(id), { field: 'syncVersion', value: before.syncVersion }]
  const wrote = await store.updateMany(SUBSCRIPTION, mine, { ...snapshot })
  const row = await store.findOne<SubscriptionRow>(SUBSCRIPTION, byStripeId(id))
  if (wrote === 1 && row) await report(ctx, before, row)
  return row
}
