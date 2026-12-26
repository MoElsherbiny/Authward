import type { EmitContext, Where } from '@authward/core'
import type { Billing } from './billing'
import { closeBilling } from './deletion'
import { planNamed } from './plans'
import { isOver, SUBSCRIPTION, type SubscriptionRow } from './rows'
import { syncSeats } from './seats'
import { syncSubscription } from './sync'

const BATCH = 100

/** What a run of `syncStripe` did. */
export interface StripeSyncResult {
  /** Subscriptions read again from Stripe. */
  readonly checked: number
  /** Subscriptions whose number of seats was wrong. */
  readonly seatsChanged: number
  /** Subscriptions ended because their organization no longer exists. */
  readonly closed: number
  /** Subscriptions that could not be checked. They are logged and tried again next time. */
  readonly failed: number
}

type Counts = { checked: number; seatsChanged: number; closed: number; failed: number }

async function reconcileOne(
  ctx: EmitContext,
  billing: Billing,
  row: SubscriptionRow,
  counts: Counts,
): Promise<void> {
  const { context, settings } = billing
  const { referenceType, referenceId } = row
  if (referenceType === 'organization' && context.schema.organization) {
    const where = [{ field: 'id', value: referenceId }]
    if ((await context.store.count('organization', where)) === 0) {
      await closeBilling(billing, context.store, { type: 'organization', id: referenceId })
      counts.closed += 1
      return
    }
  }
  const current = await syncSubscription(ctx, billing, row.stripeSubscriptionId)
  counts.checked += 1
  const perMember = planNamed(settings.plans, current?.plan ?? null)?.seats === 'members'
  if (current && !isOver(current.status) && referenceType === 'organization' && perMember)
    counts.seatsChanged += await syncSeats(ctx, billing, referenceId)
}

/** Compares every running subscription with Stripe and puts right what a lost message left wrong. */
export async function reconcile(ctx: EmitContext, billing: Billing): Promise<StripeSyncResult> {
  const { store, logger } = billing.context
  const counts: Counts = { checked: 0, seatsChanged: 0, closed: 0, failed: 0 }
  let last: string | undefined
  for (;;) {
    const after: Where[] = last === undefined ? [] : [{ field: 'id', operator: 'gt', value: last }]
    const rows = await store.findMany<SubscriptionRow>(SUBSCRIPTION, {
      where: [
        { field: 'status', operator: 'not_in', value: ['canceled', 'incomplete_expired'] },
        ...after,
      ],
      sortBy: { field: 'id', direction: 'asc' },
      limit: BATCH,
    })
    for (const row of rows) {
      try {
        await reconcileOne(ctx, billing, row, counts)
      } catch (error) {
        counts.failed += 1
        logger.error('stripe: a subscription could not be checked', error)
      }
    }
    if (rows.length < BATCH) return counts
    last = rows.at(-1)?.id
  }
}
