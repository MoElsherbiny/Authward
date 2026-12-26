---
name: authward-core
description: "Framework-agnostic auth engine built on Web standard Request and Response. Use when creating or configuring createAuth: sessions, email and password, social sign-in, passwordless, cookies, rate limits, hooks or errors."
---

# @authward/core

`@authward/core` is the engine of Authward, a TypeScript auth library for apps that keep users in
their own database. It handles sessions, email and password, and social sign-in through one function
that takes a web `Request` and returns a `Response`, so it works with any framework.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The
[compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/core @authward/memory
# or
npm install @authward/core @authward/memory
```

`@authward/memory` keeps the quick start free of setup. It loses its data on restart, so use a real
[database adapter](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/adapters.md) in an
app.

## Quick start

1. Make a secret and put it in the environment as `AUTH_SECRET`:

```bash
npx @authward/cli secret
```

2. Create `auth.ts`. The READMEs of the other packages import `auth` from this file:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

export const auth = createAuth({
  secret: process.env.AUTH_SECRET, // 32 or more random characters
  baseURL: 'http://localhost:3000', // your public https address in production
  database: memoryAdapter(),
  emailAndPassword: { enabled: true },
})
```

3. Send every request under `/api/auth` to `auth.handler`. Bun, Deno and edge platforms can call it
   as it is. For Node.js servers and frameworks, use an [integration
package](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/integrations.md):

```ts
// server.ts
import { auth } from './auth'

export default { fetch: auth.handler }
```

4. Check it: `GET /api/auth/ok` answers `{ "ok": true }`. The same endpoints are typed functions on
   the server:

```ts
import { auth } from './auth'

await auth.api.ok() // { ok: true }
const session = await auth.api.getSession({ headers: request.headers }) // null when signed out
```

To add social sign-in, pass providers to `createAuth`:

```ts
import { createAuth } from '@authward/core'
import { github } from '@authward/core/social-providers'
import { memoryAdapter } from '@authward/memory'

export const auth = createAuth({
  database: memoryAdapter(),
  socialProviders: [
    github({
      clientId: process.env.GITHUB_CLIENT_ID!,
      clientSecret: process.env.GITHUB_CLIENT_SECRET!,
    }),
  ],
})
```

## What's included

- **Engine:** `createAuth` checks its options at start-up. Endpoints validate input with any
  Standard Schema library (Zod, Valibot, ArkType) and run through one pipeline for HTTP and
  `auth.api`, with endpoint hooks, database hooks and plugins. Errors are an `AuthwardError` with a
  stable code.
- **Sessions:** 256-bit tokens stored as SHA-256 hashes, signed `HttpOnly` `SameSite=Lax` cookies
  with `__Host-` or `__Secure-` prefixes, and CSRF `Origin` checks. A signed cookie cache and
  secondary storage are optional.
- **Bearer tokens:** off by default. Turn on `session.bearer` for mobile, desktop and terminal
  clients.
- **Email and password:** sign-up, sign-in, email verification, password reset, email and password
  changes, and account deletion. New and changed passwords need 15 characters by default. Hashing is
  scrypt, or your own `PasswordHasher`.
- **Social sign-in:** 30 providers in `@authward/core/social-providers`, with PKCE wherever the
  provider supports it, single-use state, ID-token checks and encrypted provider tokens.
  `oauthProxy` makes sign-in work on preview deployments.
- **Rate limits and lockout:** limits per IP and path, and an account `lockout` that a stranger
  can't use to lock out the owner's own devices.
- **Redis:** `redisStorage` in `@authward/core/redis` works with Redis, Valkey and Upstash, through
  any client.
- **Secret rotation:** `previousSecrets` keeps everyone signed in, and `npx @authward/cli reseal`
  moves stored secrets to the new one before you drop the old.
- **Your own fields:** `user.additionalFields`, `session.additionalFields` and a typed
  `session.extend`.
- **Observability:** security events (`onEvent`), optional OpenTelemetry spans and metrics
  (`telemetry`), a logger that redacts secrets, request ids, and health checks at `/ok` and
  `/ready`.

## Production notes

- Read `secret` from `AUTH_SECRET` (at least 32 random bytes from `npx @authward/cli secret`) and
  set `baseURL` to your public `https://` origin.
- Behind a reverse proxy or serverless host, set `advanced.ipAddressHeaders` to the header your
  platform controls (never a spoofable client header) so rate limits apply per visitor.
- Run `npx @authward/cli doctor --production` in CI before deploying.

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

- references/core.md
- references/sessions.md
- references/email-password.md
- references/social.md
- references/passwordless.md
- references/observability.md
- references/runtimes.md
