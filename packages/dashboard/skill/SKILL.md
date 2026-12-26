---
name: authward-dashboard
description: "An admin dashboard you mount at a route: users, sessions, organizations, API keys and the audit log, behind the admin role and a second-factor check. Use when mounting the admin dashboard for users, sessions, organizations, API keys and the audit log."
---

# @authward/dashboard

`@authward/dashboard` is an admin dashboard you mount at a route of an Authward app, so your team
can manage users, sessions, organizations, API keys and the audit log. It sends plain HTML with no
scripts.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The
[compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/dashboard @authward/core @authward/plugins
# or
npm install @authward/dashboard @authward/core @authward/plugins
```

## Quick start

1. Add the plugins and make the dashboard. `admin` decides who gets in, and `twoFactor` is there
   because the dashboard asks for a second factor:

```ts
// lib/dashboard.ts
import { createAuth } from '@authward/core'
import { createDashboard } from '@authward/dashboard'
import { admin, auditLog, twoFactor } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [admin(), twoFactor(), auditLog()],
})

export const dashboard = createDashboard(auth, { basePath: '/auth-admin', signInURL: '/sign-in' })
```

2. Send every `GET` and `POST` under that path to `dashboard.handler`:

```ts
// Next.js: app/auth-admin/[[...path]]/route.ts
import { dashboard } from '@/lib/dashboard'

export const GET = (request: Request) => dashboard.handler(request)
export const POST = GET
```

```ts
// Hono
app.all('/auth-admin', (c) => dashboard.handler(c.req.raw))
app.all('/auth-admin/*', (c) => dashboard.handler(c.req.raw))
```

3. Sign in as a user with the `admin` role and two-factor turned on, then open `/auth-admin`.

## What's included

- `createDashboard(auth, options)`: returns a Web-standard `handler(request)` mountable in any
  framework.
- Enforces the `admin` plugin's permission checks on every page, so a support role sees only what it
  was granted.
- Pages for users, sessions, organizations, SSO connections, API keys, webhook deliveries and the
  audit log, with a tamper check and a full CSV export.
- Requires a fresh second-factor confirmation every 15 minutes by default before allowing
  administrative actions.
- Routes every mutation (ban/unban, role changes, session revocation, user deletion) through
  Authward's admin endpoints so rate limits and audit logging always apply.
- Renders server-side HTML with no client-side scripts under a strict `Content-Security-Policy`.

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

- references/dashboard.md
