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

## Documentation

- [Admin dashboard](https://authward.buildwithsherbo.com/docs/plugins/dashboard)
- [Dashboard reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/dashboard.md)
- [Operating Authward in production](https://github.com/MoElsherbiny/Authward/blob/main/docs/guides/operating-authward.md)
- [Example app](https://github.com/MoElsherbiny/Authward/tree/main/examples/hono-app)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
