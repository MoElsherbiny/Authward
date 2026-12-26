import type { EmitContext } from '@authward/core'
import type { Billing } from './billing'
import { stripeError } from './errors'
import { CUSTOMER, EVENT, isTaken, SUBSCRIPTION, type SubscriptionRow } from './rows'
import { verifyStripeSignature } from './signature'
import { idOf, subscriptionOf } from './snapshot'
import { syncSubscription } from './sync'
import type { StripeEvent } from './types'

/** How long one worker may hold an event before another may take it over. */
const LEASE = 60_000
/** Longer than anyone can send an event again: 30 days with the Stripe CLI. */
const REMEMBER = 35 * 86_400_000

interface EventRow extends Record<string, unknown> {
  readonly id: string
  readonly processedAt: Date | null
  readonly leaseUntil: Date
}

function parseEvent(payload: string): StripeEvent {
  try {
    const event = JSON.parse(payload) as StripeEvent
    if (typeof event.id === 'string' && typeof event.type === 'string' && event.data?.object)
      return event
  } catch {
    // Refused below.
  }
  // Signed, but not a snapshot event: the endpoint is set up for "thin" events.
  throw stripeError('STRIPE_INVALID_SIGNATURE', new Error('not a snapshot event'))
}

/**
 * Takes an event for this request, so two deliveries of it never run side by side.
 * @returns the lease expiry owned by this worker, or `null` when it was handled before
 * @throws AuthwardError STRIPE_EVENT_IN_PROGRESS, so Stripe sends it again later
 */
async function claim({ context }: Billing, event: StripeEvent): Promise<Date | null> {
  const { store } = context
  const now = context.now()
  const leaseUntil = new Date(now.getTime() + LEASE)
  const where = [{ field: 'eventId', value: event.id }]
  try {
    await store.create(EVENT, {
      eventId: event.id,
      type: event.type,
      processedAt: null,
      leaseUntil,
      expiresAt: new Date(now.getTime() + REMEMBER),
    })
    return leaseUntil
  } catch (error) {
    if (!isTaken(error)) throw error
  }
  const row = await store.findOne<EventRow>(EVENT, where)
  if (row?.processedAt) return null
  // A worker that died leaves its lease to pass. Only one of those waiting moves the row.
  const taken = await store.updateMany(
    EVENT,
    [
      ...where,
      { field: 'processedAt', value: null },
      { field: 'leaseUntil', operator: 'lt', value: now },
    ],
    { leaseUntil },
  )
  if (taken === 1) return leaseUntil
  throw stripeError('STRIPE_EVENT_IN_PROGRESS')
}

/** Settles what a deleted customer had, then forgets the link, so the next payment makes a new one. */
async function forgetCustomer(ctx: EmitContext, billing: Billing, id: string): Promise<void> {
  const { store } = billing.context
  const where = [{ field: 'customerId', value: id }]
  for (const row of await store.findMany<SubscriptionRow>(SUBSCRIPTION, { where }))
    await syncSubscription(ctx, billing, row.stripeSubscriptionId)
  await store.deleteMany(CUSTOMER, where)
}

async function handle(ctx: EmitContext, billing: Billing, event: StripeEvent): Promise<void> {
  const { object } = event.data
  const customerId = event.type === 'customer.deleted' ? idOf(object) : null
  if (customerId) await forgetCustomer(ctx, billing, customerId)
  const subscriptionId = subscriptionOf(event.type, object)
  if (subscriptionId) await syncSubscription(ctx, billing, subscriptionId)
  await billing.settings.onEvent?.(event, billing.context)
}

/**
 * Checks and handles one webhook request. An event counts as handled only once everything has
 * worked: any error frees it again and reaches Stripe, which sends it once more.
 * @returns whether the event was handled now, and not before
 */
export async function receiveEvent(
  ctx: EmitContext,
  billing: Billing,
  payload: string,
  header: string | null,
): Promise<boolean> {
  const { context, settings } = billing
  const now = context.now()
  const secrets = settings.webhookSecrets
  if (!(await verifyStripeSignature({ payload, header, secrets, now })))
    throw stripeError('STRIPE_INVALID_SIGNATURE')
  const event = parseEvent(payload)
  const leaseUntil = await claim(billing, event)
  if (!leaseUntil) return false
  const owned = [
    { field: 'eventId', value: event.id },
    { field: 'leaseUntil', value: leaseUntil },
    { field: 'processedAt', value: null },
  ]
  try {
    await handle(ctx, billing, event)
  } catch (error) {
    await context.store.deleteMany(EVENT, owned)
    throw error
  }
  await context.store.updateMany(EVENT, owned, { processedAt: context.now() })
  return true
}
