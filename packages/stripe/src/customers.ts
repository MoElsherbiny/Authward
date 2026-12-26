import { type EmitContext, emitEvent, findUserById } from '@authward/core'
import type { Billing } from './billing'
import { stripeError } from './errors'
import { byReference, CUSTOMER, type CustomerRow, isTaken } from './rows'
import type { BillingReference } from './types'

/** The Stripe customer of a user or organization, or `null` when there is none yet. */
export function findCustomer(
  { context }: Billing,
  reference: BillingReference,
): Promise<CustomerRow | null> {
  return context.store.findOne<CustomerRow>(CUSTOMER, byReference(reference))
}

/** The name and address Stripe shows on invoices. */
async function detailsOf(
  { context }: Billing,
  { type, id }: BillingReference,
  contactEmail: string | undefined,
): Promise<{ name: string; email?: string }> {
  if (type === 'user') {
    const user = await findUserById(context.store, id)
    if (!user) throw stripeError('STRIPE_NO_CUSTOMER')
    return { name: user.name, email: user.email }
  }
  const organization = await context.store.findOne<{ name: string }>('organization', [
    { field: 'id', value: id },
  ])
  if (!organization) throw stripeError('STRIPE_NO_CUSTOMER')
  return { name: organization.name, ...(contactEmail ? { email: contactEmail } : {}) }
}

/**
 * The Stripe customer of a user or organization, created on first use. Two requests at once end
 * up with the same one: Stripe answers both alike, and only one row can be stored.
 * @param contactEmail where an organization's invoices go at first
 */
export async function ensureCustomer(
  ctx: EmitContext,
  billing: Billing,
  reference: BillingReference,
  contactEmail?: string,
): Promise<CustomerRow> {
  const existing = await findCustomer(billing, reference)
  if (existing) return existing
  const { type, id } = reference
  const details = await detailsOf(billing, reference, contactEmail)
  const params = { ...details, metadata: { authward_type: type, authward_id: id } }
  const customer = await billing.api.post('/v1/customers', params)
  if (typeof customer.id !== 'string') throw stripeError('STRIPE_REQUEST_FAILED')
  try {
    const row = await billing.context.store.create<CustomerRow>(CUSTOMER, {
      referenceType: type,
      referenceId: id,
      customerId: customer.id,
    })
    if (!row) throw stripeError('STRIPE_REQUEST_FAILED')
    const about = type === 'user' ? { userId: id } : { userId: null }
    const organizationId = type === 'organization' ? { organizationId: id } : {}
    const detail = { customerId: customer.id, ...organizationId }
    await emitEvent(ctx, { type: 'stripe.customer-created', ...about, detail })
    return row
  } catch (error) {
    const winner = isTaken(error) ? await findCustomer(billing, reference) : null
    if (!winner) throw error
    // Another request was faster. This customer has nothing on it yet.
    await billing.api.remove(`/v1/customers/${encodeURIComponent(customer.id)}`)
    return winner
  }
}
