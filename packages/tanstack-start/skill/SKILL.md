---
name: authward-tanstack-start
description: "TanStack Start integration: server route handlers, session reads and cookies for server functions. Use when adding Authward to a TanStack Start app: the auth server route, the request middleware, or server functions."
---

# @authward/tanstack-start

`@authward/tanstack-start` connects Authward to a TanStack Start app: it serves the auth routes,
gives server functions the user and session, and forwards cookies.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need
TanStack Start 1.133.31 or a later 1.x. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/tanstack-start @authward/core
# or
npm install @authward/tanstack-start @authward/core
```

## Quick start

`~/lib/auth` is the file that exports `auth`, your Authward instance. If you don't have one yet,
start with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Serve the auth routes:

```ts
// src/routes/api/auth/$.ts
import { createFileRoute } from '@tanstack/react-router'
import { authHandlers } from '@authward/tanstack-start'
import { auth } from '~/lib/auth'

export const Route = createFileRoute('/api/auth/$')({
  server: { handlers: authHandlers(auth) },
})
```

2. Make the session middleware:

```ts
// src/lib/auth-middleware.ts
import { createMiddleware } from '@tanstack/react-start'
import { authContext } from '@authward/tanstack-start'
import { auth } from '~/lib/auth'

export const authMiddleware = createMiddleware().server(authContext(auth))
```

3. Add `authMiddleware` to `requestMiddleware` in `createStart`, so it runs for every request.
   Server functions then get `context.user` and `context.session`.

## What's included

- `authHandlers(auth)`: serves every Authward endpoint from a single catch-all TanStack Start server
  route.
- `authContext(auth)`: server middleware that injects `context.user` and `context.session` (`null`
  when signed out) into server functions.
- `getSession(auth, request)`: reads the current session directly when not using middleware (for
  example with `getRequest()`).
- `cookieHeaders(response)`: extracts `Set-Cookie` header lines from an `auth.api` call
  (`asResponse: true`) to forward via `setResponseHeader`.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Set `advanced.ipAddressHeaders` in `createAuth` to the header your hosting platform sets so rate
  limits apply per visitor.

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

- references/fullstack.md
- references/client.md
