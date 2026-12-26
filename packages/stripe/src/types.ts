import type { AuthContext, FetchFn, User } from '@authward/core'

/** Who pays: one user, or an organization. */
export interface BillingReference {
  readonly type: 'user' | 'organization'
  readonly id: string
}

/** One plan people can subscribe to. */
export interface StripePlan {
  /** Your name for it, such as `pro`. */
  readonly name: string
  /**
   * Stripe price ids by billing interval, such as `{ month: 'price_1', year: 'price_2' }`. The
   * first is used when none is asked for.
   */
  readonly prices: Readonly<Record<string, string>>
  /** Days to try it for free. Each customer gets one trial, on any plan. */
  readonly trialDays?: number
  /**
   * How the quantity is set. `members` bills an organization for each member and follows them as
   * they come and go; `chosen` takes the number the buyer asks for. Default: always 1.
   */
  readonly seats?: 'members' | 'chosen'
  /** Names of what the plan includes, for `hasFeature`. */
  readonly features?: readonly string[]
  /** Numbers the plan allows, such as `{ projects: 10 }`. `null` is no limit. */
  readonly limits?: Readonly<Record<string, number | null>>
}

/** What a request wants to do with billing. */
export type BillingAction = 'read' | 'manage'

/** The part of the official `stripe` client (version 17 or later) this plugin uses. */
export interface StripeClientLike {
  rawRequest(
    method: string,
    path: string,
    params?: Record<string, unknown>,
    options?: { readonly idempotencyKey?: string; readonly apiVersion?: string },
  ): Promise<unknown>
}

/** Options for the `stripe` plugin. */
export interface StripeOptions {
  /** Your secret or restricted API key. Give this or `client`. */
  readonly apiKey?: string
  /** An official `stripe` client to send requests with, instead of `apiKey`. */
  readonly client?: StripeClientLike
  /**
   * The signing secret of the webhook endpoint, starting with `whsec_`. Give both while you roll
   * it.
   */
  readonly webhookSecret: string | readonly string[]
  /** The plans people can choose. */
  readonly plans: readonly StripePlan[]
  /** Creates a Stripe customer as soon as a user signs up. Default: when they first pay. */
  readonly createCustomerOnSignUp?: boolean
  /**
   * Whether a member may read or manage an organization's billing. Default: every member reads,
   * and members whose role is `owner` or `admin` manage.
   */
  readonly authorizeOrganization?: (data: {
    readonly user: User
    readonly organizationId: string
    readonly role: string
    readonly action: BillingAction
    readonly context: AuthContext
  }) => boolean | Promise<boolean>
  /** Keep access while Stripe retries a failed payment (`past_due`). Default true. */
  readonly allowPastDue?: boolean
  /** Let people start a trial without a card. It ends by itself unless they add one. */
  readonly trialWithoutCard?: boolean
  /** Let people enter promotion codes at checkout. Default false. */
  readonly allowPromotionCodes?: boolean
  /** Turn on Stripe Tax at checkout. Default false. */
  readonly automaticTax?: boolean
  /** How seat and plan changes are billed. Default `create_prorations`. */
  readonly prorationBehavior?: 'create_prorations' | 'always_invoice' | 'none'
  /**
   * What happens in Stripe when a user or organization is deleted here. `cancel` ends their
   * subscriptions at once, `delete-customer` also deletes the customer, and `keep` changes
   * nothing. Default `cancel`.
   */
  readonly onDelete?: 'cancel' | 'delete-customer' | 'keep'
  /** Called once per webhook event, after this plugin has handled it. Throw to have it sent again. */
  readonly onEvent?: (event: StripeEvent, context: AuthContext) => void | Promise<void>
  /** The Stripe API version to ask for. Default {@link STRIPE_API_VERSION}. */
  readonly apiVersion?: string
  /** The fetch requests go through. Default the auth's `fetch`. */
  readonly fetch?: FetchFn
}

/** A webhook event as Stripe sends it. */
export interface StripeEvent {
  readonly id: string
  readonly type: string
  /** Seconds since 1970. Two events can share it, so never sort by it. */
  readonly created: number
  readonly data: { readonly object: Readonly<Record<string, unknown>> }
  readonly [key: string]: unknown
}

/** Where a subscription stands, in Stripe's words. */
export type SubscriptionStatus =
  | 'incomplete'
  | 'incomplete_expired'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'paused'

/** A subscription as the API returns it. */
export interface Subscription {
  readonly id: string
  readonly stripeSubscriptionId: string
  readonly referenceType: BillingReference['type']
  readonly referenceId: string
  /** The plan's name, or `null` for a price that is in none of the plans. */
  readonly plan: string | null
  readonly interval: string | null
  readonly status: SubscriptionStatus
  readonly seats: number
  readonly periodStart: Date | null
  readonly periodEnd: Date | null
  readonly trialEnd: Date | null
  /** It ends at `periodEnd` unless it is resumed. */
  readonly cancelAtPeriodEnd: boolean
  readonly endedAt: Date | null
}

/** What a user or organization may use right now. */
export interface Entitlements {
  /** Whether a subscription gives access now. */
  readonly active: boolean
  readonly plan: string | null
  readonly status: SubscriptionStatus | null
  readonly trialing: boolean
  readonly features: readonly string[]
  readonly limits: Readonly<Record<string, number | null>>
  readonly seats: number
  readonly periodEnd: Date | null
  readonly cancelAtPeriodEnd: boolean
}

/** Options after checks and defaults. */
export interface ResolvedStripe {
  readonly apiKey: string | null
  readonly client: StripeClientLike | null
  readonly webhookSecrets: readonly string[]
  readonly plans: readonly StripePlan[]
  readonly createCustomerOnSignUp: boolean
  readonly authorizeOrganization: NonNullable<StripeOptions['authorizeOrganization']>
  readonly allowPastDue: boolean
  readonly trialWithoutCard: boolean
  readonly allowPromotionCodes: boolean
  readonly automaticTax: boolean
  readonly prorationBehavior: NonNullable<StripeOptions['prorationBehavior']>
  readonly onDelete: NonNullable<StripeOptions['onDelete']>
  readonly onEvent: StripeOptions['onEvent'] | null
  readonly apiVersion: string
  readonly fetch: FetchFn | null
}
