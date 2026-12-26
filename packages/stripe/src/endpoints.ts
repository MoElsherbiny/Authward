import {
  type AuthContext,
  createEndpoint,
  type Endpoint,
  type EndpointContext,
  type StandardSchemaV1,
} from '@authward/core'
import { requireBilling, returnAddress } from './access'
import { apiPath } from './api'
import type { Billing } from './billing'
import { openCheckout, quantityFor } from './checkout'
import { findCustomer } from './customers'
import { currentSubscription, entitlementsOf, subscriptionsOf } from './entitlements'
import { stripeError } from './errors'
import type { FormValue } from './form'
import { priceOf } from './plans'
import { reconcile, type StripeSyncResult } from './reconcile'
import { publicSubscription, type SubscriptionRow } from './rows'
import {
  type BillingScope,
  changePlanBody,
  checkoutBody,
  entitlementsBody,
  portalBody,
  scopeInput,
  webhookBody,
} from './schemas'
import { syncSubscription } from './sync'
import type { Entitlements, Subscription } from './types'
import { receiveEvent } from './webhook'

/** A page at Stripe to send the browser to. */
export interface StripePage {
  readonly url: string
}

type Post<P extends string, B extends StandardSchemaV1, R> = Endpoint<P, 'POST', B, undefined, R>

/** Every endpoint of the `stripe` plugin. */
export type StripeEndpoints = {
  readonly stripeCheckout: Post<'/stripe/checkout', typeof checkoutBody, StripePage>
  readonly stripePortal: Post<'/stripe/portal', typeof portalBody, StripePage>
  readonly changeStripePlan: Post<'/stripe/change-plan', typeof changePlanBody, Subscription>
  readonly cancelStripeSubscription: Post<'/stripe/cancel', typeof scopeInput, Subscription>
  readonly resumeStripeSubscription: Post<'/stripe/resume', typeof scopeInput, Subscription>
  readonly listStripeSubscriptions: Endpoint<
    '/stripe/subscriptions',
    'GET',
    undefined,
    typeof scopeInput,
    Subscription[]
  >
  readonly myStripeEntitlements: Endpoint<
    '/stripe/entitlements',
    'GET',
    undefined,
    typeof scopeInput,
    Entitlements
  >
  readonly stripeWebhook: Post<'/stripe/webhook', typeof webhookBody, { received: boolean }>
  readonly stripeEntitlements: Endpoint<
    '/stripe/entitlements-of',
    'POST',
    typeof entitlementsBody,
    undefined,
    Entitlements,
    true
  >
  readonly syncStripe: Endpoint<
    '/stripe/sync',
    'POST',
    undefined,
    undefined,
    StripeSyncResult,
    true
  >
}

/** Changes a running subscription at Stripe and returns it as it is afterwards. */
async function change(
  ctx: { readonly context: AuthContext },
  billing: Billing,
  row: SubscriptionRow,
  params: Readonly<Record<string, FormValue>>,
): Promise<Subscription> {
  await billing.api.post(apiPath`/v1/subscriptions/${row.stripeSubscriptionId}`, params)
  const updated = await syncSubscription(ctx, billing, row.stripeSubscriptionId)
  if (!updated) throw stripeError('STRIPE_NO_SUBSCRIPTION')
  return publicSubscription(updated)
}

/** Turns "cancel at the end of the period" on or off. */
async function setCancel(
  ctx: EndpointContext<BillingScope>,
  billing: Billing,
  cancel: boolean,
): Promise<Subscription> {
  const { reference } = await requireBilling(ctx, billing, ctx.body.organizationId, 'manage')
  const row = await currentSubscription(billing, reference)
  if (!row) throw stripeError('STRIPE_NO_SUBSCRIPTION')
  return change(ctx, billing, row, { cancel_at_period_end: cancel })
}

/** Builds the endpoints. */
export function stripeEndpoints(billingOf: (context: AuthContext) => Billing): StripeEndpoints {
  return {
    /** `POST /stripe/checkout`: a Stripe page to subscribe to a plan. */
    stripeCheckout: createEndpoint(
      '/stripe/checkout',
      { method: 'POST', body: checkoutBody },
      async (ctx): Promise<StripePage> => {
        const billing = billingOf(ctx.context)
        const { organizationId } = ctx.body
        const { user, reference } = await requireBilling(ctx, billing, organizationId, 'manage')
        return { url: await openCheckout(ctx, billing, reference, user.email) }
      },
    ),
    /** `POST /stripe/portal`: Stripe's page for cards, invoices and cancelling. */
    stripePortal: createEndpoint(
      '/stripe/portal',
      { method: 'POST', body: portalBody },
      async (ctx): Promise<StripePage> => {
        const billing = billingOf(ctx.context)
        const { organizationId, returnURL } = ctx.body
        const { reference } = await requireBilling(ctx, billing, organizationId, 'manage')
        const customer = await findCustomer(billing, reference)
        if (!customer) throw stripeError('STRIPE_NO_CUSTOMER')
        const session = await billing.api.post('/v1/billing_portal/sessions', {
          customer: customer.customerId,
          return_url: returnAddress(ctx, returnURL),
        })
        if (typeof session.url !== 'string') throw stripeError('STRIPE_REQUEST_FAILED')
        return { url: session.url }
      },
    ),
    /** `POST /stripe/change-plan`: moves the running subscription to another plan or interval. */
    changeStripePlan: createEndpoint(
      '/stripe/change-plan',
      { method: 'POST', body: changePlanBody },
      async (ctx): Promise<Subscription> => {
        const billing = billingOf(ctx.context)
        const { organizationId, plan, interval, seats } = ctx.body
        const { reference } = await requireBilling(ctx, billing, organizationId, 'manage')
        const row = await currentSubscription(billing, reference)
        if (!row?.itemId) throw stripeError('STRIPE_NO_SUBSCRIPTION')
        if (row.status === 'past_due') throw stripeError('STRIPE_NOT_ALLOWED')
        const { plans, prorationBehavior } = billing.settings
        const price = priceOf(plans, plan, interval ?? row.interval ?? undefined)
        const quantity = await quantityFor(billing, price, reference, seats ?? row.seats)
        const currentRank = plans.findIndex((candidate) => candidate.name === row.plan)
        const targetRank = plans.findIndex((candidate) => candidate.name === price.plan.name)
        const endTrial =
          row.status === 'trialing' &&
          (!price.plan.trialDays || targetRank > currentRank || quantity > row.seats)
        return change(ctx, billing, row, {
          items: [{ id: row.itemId, price: price.priceId, quantity }],
          proration_behavior: prorationBehavior,
          ...(endTrial ? { trial_end: 'now', payment_behavior: 'error_if_incomplete' } : {}),
        })
      },
    ),
    /** `POST /stripe/cancel`: ends the subscription when the paid period is over. */
    cancelStripeSubscription: createEndpoint(
      '/stripe/cancel',
      { method: 'POST', body: scopeInput },
      (ctx): Promise<Subscription> => setCancel(ctx, billingOf(ctx.context), true),
    ),
    /** `POST /stripe/resume`: takes back a cancellation before the period is over. */
    resumeStripeSubscription: createEndpoint(
      '/stripe/resume',
      { method: 'POST', body: scopeInput },
      (ctx): Promise<Subscription> => setCancel(ctx, billingOf(ctx.context), false),
    ),
    /** `GET /stripe/subscriptions`: subscriptions, ended ones too, newest first. */
    listStripeSubscriptions: createEndpoint(
      '/stripe/subscriptions',
      { method: 'GET', query: scopeInput },
      async (ctx): Promise<Subscription[]> => {
        const billing = billingOf(ctx.context)
        const { reference } = await requireBilling(ctx, billing, ctx.query.organizationId, 'read')
        return (await subscriptionsOf(ctx.context, reference)).map(publicSubscription)
      },
    ),
    /** `GET /stripe/entitlements`: what the signed-in user or their organization may use. */
    myStripeEntitlements: createEndpoint(
      '/stripe/entitlements',
      { method: 'GET', query: scopeInput },
      async (ctx): Promise<Entitlements> => {
        const billing = billingOf(ctx.context)
        const { reference } = await requireBilling(ctx, billing, ctx.query.organizationId, 'read')
        return entitlementsOf(billing, reference)
      },
    ),
    /** `POST /stripe/webhook`: where Stripe sends events. The signature proves who sent them. */
    stripeWebhook: createEndpoint(
      '/stripe/webhook',
      { method: 'POST', body: webhookBody, rawBody: true, skipOriginCheck: true },
      async (ctx): Promise<{ received: boolean }> => {
        const header = ctx.headers.get('stripe-signature')
        await receiveEvent(ctx, billingOf(ctx.context), ctx.body, header)
        return { received: true }
      },
    ),
    /** `auth.api.stripeEntitlements`: what any user or organization may use, for your server. */
    stripeEntitlements: createEndpoint(
      '/stripe/entitlements-of',
      { method: 'POST', body: entitlementsBody, serverOnly: true },
      (ctx): Promise<Entitlements> => {
        const { userId, organizationId } = ctx.body
        const id = userId ?? organizationId ?? ''
        const type = userId === undefined ? 'organization' : 'user'
        return entitlementsOf(billingOf(ctx.context), { type, id })
      },
    ),
    /** `auth.api.syncStripe`: compares every running subscription with Stripe. Run it daily. */
    syncStripe: createEndpoint(
      '/stripe/sync',
      { method: 'POST', serverOnly: true },
      (ctx): Promise<StripeSyncResult> => reconcile(ctx, billingOf(ctx.context)),
    ),
  }
}
