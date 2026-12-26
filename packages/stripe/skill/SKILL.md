---
name: authward-stripe
description: "Subscriptions with Stripe for users and organizations: checkout, billing portal, trials, seats and entitlements. Use when charging users or organizations with Stripe: plans, checkout, trials, seats, the billing portal and checks of what a plan includes."
---

# @authward/stripe

`@authward/stripe` adds Stripe subscriptions to an Authward app, for users and organizations:
checkout, the billing portal, trials, seats per member, and checks of what a plan includes.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need a
Stripe account. The official `stripe` package is optional, from version 17 to 23. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/stripe @authward/core
# or
npm install @authward/stripe @authward/core
```

## Quick start

1. Add the plugin with your plans. Each price id comes from a product in your Stripe Dashboard:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { stripe } from '@authward/stripe'

export const auth = createAuth({
  // ...
  plugins: [
    stripe({
      apiKey: process.env.STRIPE_SECRET_KEY!,
      webhookSecret: process.env.STRIPE_WEBHOOK_SECRET!,
      plans: [{ name: 'pro', prices: { month: 'price_123' }, trialDays: 14, features: ['export'] }],
    }),
  ],
})
```

2. Create the tables:

```bash
npx @authward/cli generate   # Drizzle and Prisma. With Kysely, run `migrate`
```

3. Add a webhook endpoint in Stripe for `https://your-app.com/api/auth/stripe/webhook`, with the
   events that [Set up
Stripe](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/stripe.md#set-up-stripe)
   lists.

4. Before you do what a plan pays for, check it on the server:

```ts
import { hasFeature } from '@authward/stripe'
import { auth } from './auth'

export async function exportReport(userId: string): Promise<Response> {
  const access = await auth.api.stripeEntitlements({ body: { userId } })
  if (!hasFeature(access, 'export')) return new Response('Upgrade to export', { status: 402 })
  return new Response('Your report')
}
```

## What's included

- `stripe()`: server plugin with checkout, billing portal, plan changes, cancel and resume for the
  signed-in user or an organization they may manage.
- Webhooks that check Stripe's signature, handle each event once and don't depend on the order
  events arrive in.
- Seats that follow an organization's members, one free trial per customer, and subscriptions that
  end when the account is deleted.
- `hasFeature()` and `withinLimit()`: check what a plan includes, on the server and in the browser.
- `stripeClient()` (`@authward/stripe/client`): client plugin for `createAuthClient`.
- Works with an API key alone. The official `stripe` package is optional.

## Rules for every change

- Read the secret from AUTH_SECRET. Never write a secret, token or password into code, logs or
  error messages.
- Keep the defaults: secure cookies, CSRF origin checks, rate limits and hashed tokens are on
  for a reason. Turn one off only when the person asks, and say what it costs.
- Check the session on the server for every protected route or action. Hiding a button in the
  browser is not access control.
- Pass user input through the endpoints, which validate it. Never build SQL or queries by hand
  from it.
- Run `npx @authward/cli generate` (or `migrate` for Kysely) after adding a plugin, since plugins
  add tables.

## More

Full docs: https://authward.buildwithsherbo.com/docs. The reference files next to this one hold the API pages:

- references/stripe.md
