---
name: authward-hono
description: "Hono integration: route handler, session middleware and a route guard. Use when serving Authward from Hono on Node.js, Bun, Deno or Cloudflare Workers, or guarding Hono routes."
---

# @authward/hono

`@authward/hono` connects Authward to a Hono app: it serves the auth routes, puts the user and
session on the context with their types, and guards routes.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need
Hono 4 or 5. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/hono @authward/core
# or
npm install @authward/hono @authward/core
```

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

```ts
// index.ts
import { type AuthVariables, authHandler, requireSession, sessionMiddleware } from '@authward/hono'
import { Hono } from 'hono'
import { auth } from './auth'

const app = new Hono<{ Variables: AuthVariables }>()

app.all('/api/auth/*', authHandler(auth))
app.use('*', sessionMiddleware(auth)) // sets c.get('user') and c.get('session')
app.get('/me', requireSession(), (c) => c.json(c.get('user')))

export default app
```

On Node.js, serve the app with `@hono/node-server`. On Cloudflare Workers, bindings arrive with each
request, so follow
[`@authward/workers`](https://github.com/MoElsherbiny/Authward/blob/main/packages/workers/README.md)
instead.

## What's included

- `authHandler(auth)`: serves every Authward endpoint directly through Hono.
- `sessionMiddleware(auth)`: reads the current session once per request and stores `user` and
  `session` on Hono context (`null` when signed out).
- `requireSession()`: middleware returning `401` when no signed-in user is present.
- `AuthVariables`: typed context variables for `new Hono<{ Variables: AuthVariables }>()`.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Set `advanced.ipAddressHeaders` in `createAuth` to the header your edge platform or reverse proxy
  controls (never a spoofable client header) so rate limits apply per visitor.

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

- references/integrations.md
