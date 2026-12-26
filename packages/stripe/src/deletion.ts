import type { AuthContext, DataStore, PluginUserDeletion } from '@authward/core'
import { apiPath } from './api'
import type { Billing } from './billing'
import {
  byReference,
  CUSTOMER,
  type CustomerRow,
  isOver,
  SUBSCRIPTION,
  type SubscriptionRow,
} from './rows'
import type { BillingReference } from './types'

/**
 * Ends what someone pays for, as `onDelete` says, and forgets their rows. An error stops it with
 * the rows still there, so nobody is billed for an account that is gone.
 */
export async function closeBilling(
  { api, settings }: Billing,
  store: DataStore,
  reference: BillingReference,
): Promise<void> {
  const where = byReference(reference)
  if (settings.onDelete !== 'keep') {
    const rows = await store.findMany<SubscriptionRow>(SUBSCRIPTION, { where })
    for (const row of rows)
      if (!isOver(row.status))
        await api.remove(apiPath`/v1/subscriptions/${row.stripeSubscriptionId}`)
  }
  if (settings.onDelete === 'delete-customer') {
    const customer = await store.findOne<CustomerRow>(CUSTOMER, where)
    if (customer) await api.remove(apiPath`/v1/customers/${customer.customerId}`)
  }
  await store.deleteMany(SUBSCRIPTION, where)
  await store.deleteMany(CUSTOMER, where)
}

/** The organizations a user belongs to, remembered between a deletion and its event. */
export type LeavingMembers = Map<string, readonly string[]>

/** Ends a deleted user's billing inside the deletion: when Stripe can't be reached, it fails. */
export function stripeUserDeletion(
  billingOf: (context: AuthContext) => Billing,
  leaving: LeavingMembers,
): Required<Pick<PluginUserDeletion, 'run'>> {
  return {
    async run(user, { store, context }) {
      const organizations = context.schema.member
        ? (
            await store.findMany<{ organizationId: string }>('member', {
              where: [{ field: 'userId', value: user.id }],
            })
          ).map((row) => row.organizationId)
        : []
      await closeBilling(billingOf(context), store, { type: 'user', id: user.id })
      if (organizations.length > 0) leaving.set(user.id, organizations)
    },
  }
}
