---
name: authward-koa
description: "Koa integration: route middleware, session middleware and a route guard. Use when serving Authward from Koa or guarding Koa routes."
---

# @authward/koa

`@authward/koa` connects Authward to a Koa app: it serves the auth routes, puts the user and session
on `ctx.state`, and guards routes.

## Install

You need Node.js 22.18 or later and Koa 2 or 3. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/koa @authward/core
# or
npm install @authward/koa @authward/core
```

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

```ts
// server.ts
import Koa from 'koa'
import { type AuthState, authMiddleware, requireSession, sessionMiddleware } from '@authward/koa'
import { auth } from './auth'

const app = new Koa<AuthState>()

app.use(authMiddleware(auth)) // serves /api/auth/*, passes other paths on
app.use(sessionMiddleware(auth)) // sets ctx.state.user and ctx.state.session

app.use(requireSession()) // everything below needs a signed-in user
app.use((ctx) => {
  ctx.body = ctx.state.user
})

app.listen(3000)
```

With a router, pass the guard to one route: `router.get('/me', requireSession(), handler)`.

## What's included

- `authMiddleware(auth)`: handles requests under `basePath` and delegates all other paths to
  `next()`.
- `sessionMiddleware(auth)`: reads the session once per request into `ctx.state.user` and
  `ctx.state.session` (`null` when signed out).
- `requireSession()`: returns `401` unless a signed-in user is present on `ctx.state`.
- Works with or without a body parser and respects Koa's `app.proxy` setting for
  `X-Forwarded-Proto`.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Enable `app.proxy = true` or pass `{ trustProxy: true }` to `authMiddleware` only behind a
  reverse proxy you control.
- Configure `advanced.ipAddressHeaders` in `createAuth` to the header your proxy sets so rate limits
  apply per visitor.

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
