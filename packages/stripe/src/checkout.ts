import type { EndpointContext } from '@authward/core'
import { returnAddress } from './access'
import type { Billing } from './billing'
import { ensureCustomer } from './customers'
import { currentSubscription, subscriptionsOf } from './entitlements'
import { stripeError } from './errors'
import type { FormValue } from './form'
import { type PlanPrice, priceOf } from './plans'
import type { SubscriptionRow } from './rows'
import type { CheckoutBody } from './schemas'
import { memberCount } from './seats'
import type { BillingReference } from './types'

/** Statuses with an invoice or a card still to settle, which a second subscription would double. */
const UNSETTLED: ReadonlySet<string> = new Set(['past_due', 'unpaid', 'paused'])

/** How many of the price to bill for. */
export async function quantityFor(
  billing: Billing,
  { plan }: PlanPrice,
  reference: BillingReference,
  chosen: number,
): Promise<number> {
  if (plan.seats === 'members')
    return reference.type === 'organization' ? memberCount(billing, reference.id) : 1
  return plan.seats === 'chosen' ? chosen : 1
}

function trialOf(
  { settings }: Billing,
  { plan }: PlanPrice,
  earlier: readonly SubscriptionRow[],
): Record<string, FormValue> {
  if (!plan.trialDays || earlier.some((row) => row.trialStart !== null)) return {}
  return {
    trial_period_days: plan.trialDays,
    ...(settings.trialWithoutCard
      ? { trial_settings: { end_behavior: { missing_payment_method: 'cancel' } } }
      : {}),
  }
}

/**
 * Opens a Stripe Checkout page for a plan and returns its address.
 * @throws AuthwardError STRIPE_SUBSCRIPTION_EXISTS when there is a subscription already
 */
export async function openCheckout(
  ctx: EndpointContext<CheckoutBody>,
  billing: Billing,
  reference: BillingReference,
  email: string,
): Promise<string> {
  const { settings, context, api } = billing
  const { body } = ctx
  const price = priceOf(settings.plans, body.plan, body.interval)
  const success = returnAddress(ctx, body.successURL)
  const cancel = returnAddress(ctx, body.cancelURL)
  const earlier = await subscriptionsOf(context, reference)
  const running =
    (await currentSubscription(billing, reference)) ??
    earlier.find((row) => UNSETTLED.has(row.status))
  if (running) throw stripeError('STRIPE_SUBSCRIPTION_EXISTS')
  const customer = await ensureCustomer(ctx, billing, reference, email)
  const metadata = { authward_type: reference.type, authward_id: reference.id }
  const session = await api.post('/v1/checkout/sessions', {
    mode: 'subscription',
    customer: customer.customerId,
    client_reference_id: reference.id.slice(0, 200),
    line_items: [
      {
        price: price.priceId,
        quantity: await quantityFor(billing, price, reference, body.seats ?? 1),
      },
    ],
    success_url: success,
    cancel_url: cancel,
    metadata,
    subscription_data: { metadata, ...trialOf(billing, price, earlier) },
    ...(settings.trialWithoutCard ? { payment_method_collection: 'if_required' } : {}),
    ...(settings.allowPromotionCodes ? { allow_promotion_codes: true } : {}),
    ...(settings.automaticTax
      ? { automatic_tax: { enabled: true }, customer_update: { address: 'auto', name: 'auto' } }
      : {}),
  })
  if (typeof session.url !== 'string') throw stripeError('STRIPE_REQUEST_FAILED')
  return session.url
}
