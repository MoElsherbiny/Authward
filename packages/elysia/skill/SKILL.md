---
name: authward-elysia
description: "Elysia integration: a plugin that serves the auth routes, reads the session and guards routes. Use when serving Authward from Elysia on Bun or Node.js, or guarding Elysia routes."
---

# @authward/elysia

`@authward/elysia` connects Authward to an Elysia app on Bun or Node.js: it serves the auth routes,
adds the user and session to the context, and guards routes.

## Install

You need Elysia 1.4.24 or a later 1.x, on Bun or on Node.js 22.18 or later. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/elysia @authward/core
# or
npm install @authward/elysia @authward/core
```

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

```ts
// index.ts
import { Elysia } from 'elysia'
import { authHandler, requireSession, sessionResolver } from '@authward/elysia'
import { auth } from './auth'

const app = new Elysia()
  .all('/api/auth/*', authHandler(auth), { parse: 'none' })
  .resolve(sessionResolver(auth)) // adds user and session, null when signed out
  .get('/me', ({ user }) => user, { beforeHandle: requireSession() })

app.listen(3000)
```

`listen` works on Bun. On Node.js, Elysia needs its own Node.js adapter to listen. Keep
`{ parse: 'none' }`: Authward reads and checks the body itself.

## What's included

- `authHandler(auth)`: mounts all Authward endpoints on `/api/auth/*` (pass `{ parse: 'none' }` so
  Elysia leaves the request body for Authward).
- `sessionResolver(auth)`: resolves `user` and `session` onto Elysia's request context (`null` when
  signed out).
- `requireSession()`: `beforeHandle` guard returning `401` when no signed-in session is present.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Keep `{ parse: 'none' }` on `/api/auth/*` so Authward verifies raw request bodies and enforces
  `advanced.maxBodySize`.
- Configure `advanced.ipAddressHeaders` in `createAuth` behind a reverse proxy so rate limits apply
  per visitor.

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
