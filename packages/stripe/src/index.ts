/**
 * @authward/stripe: subscriptions with Stripe for the users and organizations of an Authward app.
 * @packageDocumentation
 */

export type { StripeEndpoints, StripePage } from './endpoints'
export { STRIPE_ERROR_CODES, type StripeErrorCode } from './errors'
export { hasFeature, withinLimit } from './features'
export { stripe } from './plugin'
export type { StripeSyncResult } from './reconcile'
export type {
  BillingScope,
  ChangePlanBody,
  CheckoutBody,
  EntitlementsBody,
  PortalBody,
} from './schemas'
export { STRIPE_API_VERSION } from './settings'
export { verifyStripeSignature } from './signature'
export type {
  BillingAction,
  BillingReference,
  Entitlements,
  StripeClientLike,
  StripeEvent,
  StripeOptions,
  StripePlan,
  Subscription,
  SubscriptionStatus,
} from './types'
