import { type AuthContext, type AuthEvent, findUserById, type User } from '@authward/core'
import { apiPath } from './api'
import type { Billing } from './billing'
import { ensureCustomer, findCustomer } from './customers'
import { closeBilling, type LeavingMembers } from './deletion'
import { syncSeats } from './seats'

/** Events after which an organization can have more or fewer members. */
const MEMBERS_CHANGED =
  /^organization\.(member-(added|removed|left)|invitation-accepted|created)$|^scim\.user-/

/** Stripe's invoices and receipts go to the customer's address, so it follows the user's. */
async function followEmail(billing: Billing, userId: string): Promise<void> {
  const { context, api } = billing
  const customer = await findCustomer(billing, { type: 'user', id: userId })
  const user: User | null = customer ? await findUserById(context.store, userId) : null
  if (customer && user)
    await api.post(apiPath`/v1/customers/${customer.customerId}`, { email: user.email })
}

function workFor(
  billing: Billing,
  event: AuthEvent,
  leaving: LeavingMembers,
): (() => Promise<unknown>) | null {
  const { context, settings } = billing
  const { type, userId } = event
  const id = event.detail?.organizationId
  const organizationId = typeof id === 'string' ? id : null
  if (type === 'user.created' && userId && settings.createCustomerOnSignUp)
    return () => ensureCustomer({ context }, billing, { type: 'user', id: userId })
  if (type === 'email.changed' && userId) return () => followEmail(billing, userId)
  if (type === 'organization.deleted' && organizationId)
    return () => closeBilling(billing, context.store, { type: 'organization', id: organizationId })
  if (organizationId && MEMBERS_CHANGED.test(type))
    return () => syncSeats({ context }, billing, organizationId)
  if (type === 'user.deleted' && userId) {
    const organizations = leaving.get(userId) ?? []
    leaving.delete(userId)
    return organizations.length > 0
      ? async () => {
          for (const left of organizations) await syncSeats({ context }, billing, left)
        }
      : null
  }
  return null
}

/**
 * Keeps Stripe up to date with what happens here, in the background: nobody joining a team waits
 * for Stripe. What fails is logged, and `auth.api.syncStripe()` puts it right later.
 */
export function followEvent(
  billingOf: (context: AuthContext) => Billing,
  leaving: LeavingMembers,
): (event: AuthEvent, context?: AuthContext) => void {
  return (event, context) => {
    if (!context) return
    const work = workFor(billingOf(context), event, leaving)
    if (work) void context.background(`stripe ${event.type}`, work)
  }
}
