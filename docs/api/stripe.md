# Billing with Stripe

`@authward/stripe` adds subscriptions for users and organizations: Stripe Checkout, the billing
portal, plan changes, free trials, seats that follow an organization's members, and what each plan
lets people do.

```sh
pnpm add @authward/stripe
```

```ts
import { createAuth } from '@authward/core'
import { organization } from '@authward/plugins'
import { stripe } from '@authward/stripe'

export const auth = createAuth({
  // ...
  plugins: [
    organization(),
    stripe({
      apiKey: env.STRIPE_SECRET_KEY,
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
      plans: [
        {
          name: 'pro',
          prices: { month: 'price_123', year: 'price_456' },
          trialDays: 14,
          features: ['export'],
          limits: { projects: 10 },
        },
        {
          name: 'team',
          prices: { month: 'price_789' },
          seats: 'members',
          features: ['export', 'sso'],
          limits: { projects: null },
        },
      ],
    }),
  ],
})
```

Leave `organization()` out when only users pay. After adding the plugin,
[create its tables](cli.md#generate): `stripeCustomer`, `stripeSubscription` and `stripeEvent`.

## Set up Stripe

1. Create a product for each plan, with a recurring price per interval, and put the price ids in
   `prices`. The keys, such as `month`, are yours to choose.
2. Add a webhook endpoint at `https://your-app.com/api/auth/stripe/webhook`. Choose the
   **snapshot** payload format and these events, then copy its signing secret:
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `customer.subscription.paused`,
   `customer.subscription.resumed`, `invoice.paid`, `invoice.payment_failed` and
   `customer.deleted`.
3. Turn on the customer portal in the Stripe Dashboard.
4. In the Checkout settings, limit customers to one subscription. The plugin refuses a second
   checkout while a subscription runs, but it can't stop someone from paying in two tabs.

Locally, `stripe listen --forward-to localhost:3000/api/auth/stripe/webhook` sends you events and
prints a signing secret to use.

To check it, subscribe with one of Stripe's test cards. `stripe.entitlements()` should then answer
`active: true`.

## Use it

```ts
import { createAuthClient } from '@authward/client'
import type { auth } from './auth'
import { stripeClient } from '@authward/stripe/client'

const authClient = createAuthClient<typeof auth>({ plugins: [stripeClient()] })

const { data } = await authClient.stripe.checkout({
  plan: 'pro',
  interval: 'year',
  successURL: '/welcome',
  cancelURL: '/pricing',
})
if (data) location.assign(data.url)
```

| Client method             | What it does                                                            |
| ------------------------- | ----------------------------------------------------------------------- |
| `stripe.checkout(body)`   | A Stripe page to subscribe to `plan`                                    |
| `stripe.portal(body)`     | Stripe's page for cards, invoices and cancelling. Takes `returnURL`     |
| `stripe.changePlan(body)` | Moves the running subscription to another `plan`, `interval` or `seats` |
| `stripe.cancel(body)`     | Ends it when the paid period is over                                    |
| `stripe.resume(body)`     | Takes that back                                                         |
| `stripe.subscriptions()`  | Every subscription, ended ones too, newest first                        |
| `stripe.entitlements()`   | What the user may use now                                               |

Each takes an `organizationId` to act for an organization instead of the signed-in user. Every
member may read an organization's billing; `owner` and `admin` roles may change it. Decide it
yourself with `authorizeOrganization`.

People coming back to `successURL` can arrive before the webhook does. Show "Setting up your plan"
and read `stripe.entitlements()` again until it is `active`.

`successURL`, `cancelURL` and `returnURL` are a path on your app or an address on a trusted origin.

## Check a plan

On the server, ask for the entitlements of a user or an organization and check them:

```ts
import { hasFeature, withinLimit } from '@authward/stripe'

const access = await auth.api.stripeEntitlements({ body: { organizationId } })
if (!hasFeature(access, 'export')) return new Response('Upgrade to export', { status: 402 })
if (!withinLimit(access, 'projects', projectCount))
  return new Response('Plan is full', { status: 402 })
```

| Field               | Meaning                                                                        |
| ------------------- | ------------------------------------------------------------------------------ |
| `active`            | A subscription gives access now                                                |
| `plan`              | Its plan, or `null` for a price that is in none of your plans                  |
| `status`            | Stripe's status                                                                |
| `trialing`          | It is in its trial                                                             |
| `features`,`limits` | From the plan. A `null` limit is no limit; a name without an entry allows none |
| `seats`             | How many it is paid for                                                        |
| `periodEnd`         | When the paid period ends                                                      |
| `cancelAtPeriodEnd` | It won't renew                                                                 |

`trialing` and `active` give access, and `past_due` does while Stripe retries the payment, unless
`allowPastDue` is `false`. With several subscriptions, the plan listed last wins. The browser can
read the same with `stripe.entitlements()`, to decide what to show. Never let it decide what is
allowed.

## Seats

With `seats: 'members'` an organization pays for each member. The quantity is set at checkout and
follows people joining, leaving and being deleted, in the background. `seats: 'chosen'` bills for
the `seats` the buyer asks for. `prorationBehavior` says how changes in between are billed.

## Trials

`trialDays` gives each user or organization one trial, on any plan. `trialWithoutCard: true` skips
the card until the trial ends; Stripe then cancels the subscription unless there is one. A person
can still get a second trial with another account or a new organization.

## Options

| Option                   | Default             | What it does                                                              |
| ------------------------ | ------------------- | ------------------------------------------------------------------------- |
| `apiKey`                 | this or `client`    | Your secret or restricted key                                             |
| `client`                 | this or `apiKey`    | An official `stripe` client, version 17 to 23                             |
| `webhookSecret`          | required            | The endpoint's signing secret, or a list while you roll it                |
| `plans`                  | required            | `name`, `prices`, `trialDays`, `seats`, `features`, `limits`              |
| `createCustomerOnSignUp` | `false`             | Make a Stripe customer at sign-up instead of at the first checkout        |
| `authorizeOrganization`  | owners and admins   | Who may read or manage an organization's billing                          |
| `allowPastDue`           | `true`              | Keep access while Stripe retries a payment                                |
| `trialWithoutCard`       | `false`             | Start trials without a card                                               |
| `allowPromotionCodes`    | `false`             | Let people enter promotion codes                                          |
| `automaticTax`           | `false`             | Use Stripe Tax at checkout                                                |
| `prorationBehavior`      | `create_prorations` | Or `always_invoice`, `none`                                               |
| `onDelete`               | `cancel`            | Or `delete-customer`, `keep`: what happens in Stripe when an account goes |
| `onEvent`                | none                | Called once per webhook event, for the rest of what you do with Stripe    |
| `apiVersion`             | `2026-12-16.endive` | The Stripe API version requests ask for                                   |
| `fetch`                  | the auth's `fetch`  | The fetch requests go through                                             |

## How it stays right

Run `auth.api.syncStripe()` once a day from a cron job. It puts right what a lost webhook left wrong.

Stripe is the only source of truth. Its events arrive late, twice and in any order, so what an
event says is never stored. It only tells the plugin to read that subscription from Stripe again,
and of several reads at once only the one that started last is kept.

- A signature over the exact body is checked before anything else, and must be less than five
  minutes old.
- Each event is handled once. When something fails, Stripe gets an error and sends it again.
- When a paid period is over and no event came, the next `entitlements` call asks Stripe. If Stripe
  can't be reached either, access ends three days later.
- `syncStripe` compares every running subscription with Stripe, corrects seats, and ends
  subscriptions of organizations that no longer exist.

Deleting a user first cancels their subscriptions. If Stripe can't be reached the deletion fails and
nothing changes, so nobody is billed for an account that is gone. An organization's subscription is
cancelled after the organization is deleted; `syncStripe` tries again if that fails.

A subscription of a customer this app didn't create is ignored, so one Stripe account can serve
several products.

## Events

`stripe.customer-created`, `stripe.subscription-started`, `stripe.subscription-changed` and
`stripe.subscription-ended`, with the plan, status and seats, for the audit log and webhooks.

## Errors

| Code                         | Status | When                                                      |
| ---------------------------- | ------ | --------------------------------------------------------- |
| `STRIPE_UNKNOWN_PLAN`        | 400    | No such plan or interval                                  |
| `STRIPE_INVALID_SIGNATURE`   | 400    | A webhook that Stripe didn't sign, or a "thin" event      |
| `STRIPE_NOT_ALLOWED`         | 403    | Not a member, or not allowed to manage billing            |
| `STRIPE_NO_CUSTOMER`         | 404    | The portal was opened before there was anything to manage |
| `STRIPE_NO_SUBSCRIPTION`     | 404    | There is no running subscription to change                |
| `STRIPE_SUBSCRIPTION_EXISTS` | 409    | A subscription runs already, or has a payment to settle   |
| `STRIPE_EVENT_IN_PROGRESS`   | 409    | The same event is being handled. Stripe tries again       |
| `STRIPE_REQUEST_FAILED`      | 502    | Stripe refused a request or didn't answer                 |

For `STRIPE_SUBSCRIPTION_EXISTS`, use `changePlan`, or send the user to the portal when a payment is
overdue.

Logs hold Stripe's error code, never its message, which can quote an address or a card.

## Related pages

- [Organizations](organization.md): members, roles and seats
- [Operating Authward](../guides/operating-authward.md#scheduled-jobs): the other daily jobs
