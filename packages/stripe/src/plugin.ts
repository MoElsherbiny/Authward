import type { AuthPlugin } from '@authward/core'
import { billingFor } from './billing'
import { type LeavingMembers, stripeUserDeletion } from './deletion'
import { type StripeEndpoints, stripeEndpoints } from './endpoints'
import { STRIPE_ERROR_CODES } from './errors'
import { followEvent } from './events'
import { stripeSchema } from './schema'
import { resolveStripe } from './settings'
import type { StripeOptions } from './types'

/**
 * Subscriptions with Stripe for users and organizations: checkout, the billing portal, plan
 * changes, free trials, seats that follow an organization's members, and what each plan allows.
 * Stripe stays the only source of truth: webhooks say that something changed, and the plugin
 * then reads the subscription from Stripe, so late, repeated and reordered events do no harm.
 * @example
 * stripe({
 *   apiKey: env.STRIPE_SECRET_KEY,
 *   webhookSecret: env.STRIPE_WEBHOOK_SECRET,
 *   plans: [{ name: 'pro', prices: { month: 'price_123' }, trialDays: 14, features: ['export'] }],
 * })
 * @throws AuthwardError INVALID_OPTIONS naming the option that is wrong
 */
export function stripe(options: StripeOptions): AuthPlugin<StripeEndpoints> {
  const billingOf = billingFor(resolveStripe(options))
  const leaving: LeavingMembers = new Map()
  return {
    id: 'stripe',
    schema: stripeSchema,
    $ERROR_CODES: STRIPE_ERROR_CODES,
    endpoints: stripeEndpoints(billingOf),
    userDeletion: stripeUserDeletion(billingOf, leaving),
    onEvent: followEvent(billingOf, leaving),
    rateLimit: [
      // Stripe sends bursts from a few addresses. The signature is checked before any work.
      { path: '/stripe/webhook', window: 10, max: 1000 },
      { path: '/stripe/checkout', window: 60, max: 10 },
      { path: '/stripe/portal', window: 60, max: 10 },
      { path: '/stripe/change-plan', window: 60, max: 10 },
    ],
  }
}
