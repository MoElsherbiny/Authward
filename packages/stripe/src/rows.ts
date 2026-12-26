import { isAuthwardError, type Where } from '@authward/core'
import type { BillingReference, Subscription, SubscriptionStatus } from './types'

export const CUSTOMER = 'stripeCustomer'
export const SUBSCRIPTION = 'stripeSubscription'
export const EVENT = 'stripeEvent'

/** A customer link as stored. */
export interface CustomerRow extends Record<string, unknown> {
  readonly id: string
  readonly referenceType: BillingReference['type']
  readonly referenceId: string
  readonly customerId: string
}

/** A subscription as stored. */
export interface SubscriptionRow extends Record<string, unknown> {
  readonly id: string
  readonly referenceType: BillingReference['type']
  readonly referenceId: string
  readonly stripeSubscriptionId: string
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
  readonly syncVersion: number
  readonly seatVersion: number
  readonly createdAt: Date
}

/** Whether a row could not be stored because another request stored it first. */
export const isTaken = (error: unknown): boolean =>
  isAuthwardError(error) && error.code === 'CONFLICT'

/** Finds the rows of one user or organization. */
export const byReference = ({ type, id }: BillingReference): Where[] => [
  { field: 'referenceType', value: type },
  { field: 'referenceId', value: id },
]

/** Over for good: Stripe never changes such a subscription again. */
export const isOver = (status: SubscriptionStatus): boolean =>
  status === 'canceled' || status === 'incomplete_expired'

/** What the API shows of a subscription. */
export function publicSubscription(row: SubscriptionRow): Subscription {
  return {
    id: row.id,
    stripeSubscriptionId: row.stripeSubscriptionId,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    plan: row.plan ?? null,
    interval: row.interval ?? null,
    status: row.status,
    seats: row.seats,
    periodStart: row.periodStart ?? null,
    periodEnd: row.periodEnd ?? null,
    trialEnd: row.trialEnd ?? null,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    endedAt: row.endedAt ?? null,
  }
}
