import type { ModelDefinition } from '@authward/core'

/** A user id or an organization id, told apart by `referenceType`. */
const reference = {
  referenceType: { type: 'string', maxLength: 16 },
  referenceId: {
    type: 'string',
    index: true,
    maxLength: 191,
    personal: { holds: 'user-id', when: { referenceType: 'user' } },
  },
} as const

const date = { type: 'date', required: false } as const

/**
 * `stripeCustomer` links a user or organization to its Stripe customer. `stripeSubscription` is
 * a copy of what Stripe says about each subscription; only Stripe's own answers change it.
 * `stripeEvent` remembers webhook events, so each is handled once.
 */
export const stripeSchema: Readonly<Record<string, Partial<ModelDefinition>>> = {
  stripeCustomer: {
    modelName: 'stripeCustomer',
    uniques: [['referenceType', 'referenceId']],
    fields: {
      ...reference,
      customerId: { type: 'string', unique: true },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
  stripeSubscription: {
    modelName: 'stripeSubscription',
    fields: {
      ...reference,
      stripeSubscriptionId: { type: 'string', unique: true },
      customerId: { type: 'string', index: true },
      itemId: { type: 'string', required: false },
      priceId: { type: 'string', required: false },
      plan: { type: 'string', required: false },
      interval: { type: 'string', required: false },
      status: { type: 'string' },
      seats: { type: 'number' },
      periodStart: date,
      periodEnd: date,
      trialStart: date,
      trialEnd: date,
      cancelAtPeriodEnd: { type: 'boolean' },
      endedAt: date,
      // Counts reads from Stripe and seat changes, so a slow, older one never wins.
      syncVersion: { type: 'number', defaultValue: 0, returned: false },
      seatVersion: { type: 'number', defaultValue: 0, returned: false },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
  stripeEvent: {
    modelName: 'stripeEvent',
    expires: 'expiresAt',
    fields: {
      eventId: { type: 'string', unique: true },
      type: { type: 'string' },
      processedAt: date,
      leaseUntil: { type: 'date' },
      expiresAt: { type: 'date', index: true },
      createdAt: { type: 'date' },
      updatedAt: { type: 'date' },
    },
  },
}
