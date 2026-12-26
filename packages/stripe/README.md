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

## Documentation

- [Stripe billing](https://authward.buildwithsherbo.com/docs/plugins/stripe)
- [Stripe reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/stripe.md)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
