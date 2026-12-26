import type { EmitContext } from '@authward/core'
import { apiPath } from './api'
import type { Billing } from './billing'
import { planNamed } from './plans'
import { byReference, isOver, SUBSCRIPTION, type SubscriptionRow } from './rows'
import { syncSubscription } from './sync'

const ROUNDS = 10

/** Members of an organization, at least 1, because Stripe can't bill for nobody. */
export async function memberCount(
  { context }: Pick<Billing, 'context'>,
  organizationId: string,
): Promise<number> {
  if (!context.schema.member) return 1
  const count = await context.store.count('member', [
    { field: 'organizationId', value: organizationId },
  ])
  return Math.max(count, 1)
}

async function bump(billing: Billing, id: string): Promise<SubscriptionRow | null> {
  const { store } = billing.context
  const where = [{ field: 'id', value: id }]
  for (let round = 0; round < ROUNDS; round++) {
    const row = await store.findOne<SubscriptionRow>(SUBSCRIPTION, where)
    if (!row) return null
    const seatVersion = row.seatVersion + 1
    const mine = [...where, { field: 'seatVersion', value: row.seatVersion }]
    if ((await store.updateMany(SUBSCRIPTION, mine, { seatVersion })) === 1)
      return { ...row, seatVersion }
  }
  return null
}

/** Whether nobody started another change since this one took its number. */
async function isLatest(billing: Billing, row: SubscriptionRow): Promise<boolean> {
  const count = await billing.context.store.count(SUBSCRIPTION, [
    { field: 'id', value: row.id },
    { field: 'seatVersion', value: row.seatVersion },
  ])
  return count === 1
}

async function syncOne(ctx: EmitContext, billing: Billing, id: string): Promise<boolean> {
  for (let round = 0; round < ROUNDS; round++) {
    const row = await bump(billing, id)
    if (!row?.itemId || isOver(row.status)) return false
    const quantity = await memberCount(billing, row.referenceId)
    if (quantity === row.seats && round === 0) return false
    await billing.api.post(apiPath`/v1/subscription_items/${row.itemId}`, {
      quantity,
      proration_behavior: billing.settings.prorationBehavior,
    })
    // Two changes at once can reach Stripe in either order. The one that was overtaken counts
    // again and sends once more, so the last number Stripe hears is the current one.
    if (!(await isLatest(billing, row))) continue
    await syncSubscription(ctx, billing, row.stripeSubscriptionId)
    return true
  }
  return false
}

/**
 * Sets the quantity of an organization's per-member subscriptions to the members it has now.
 * @returns how many subscriptions changed
 */
export async function syncSeats(
  ctx: EmitContext,
  billing: Billing,
  organizationId: string,
): Promise<number> {
  const rows = await billing.context.store.findMany<SubscriptionRow>(SUBSCRIPTION, {
    where: byReference({ type: 'organization', id: organizationId }),
  })
  let changed = 0
  for (const row of rows) {
    const plan = planNamed(billing.settings.plans, row.plan)
    if (plan?.seats === 'members' && !isOver(row.status))
      changed += Number(await syncOne(ctx, billing, row.id))
  }
  return changed
}
