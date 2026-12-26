---
name: authward-nuxt
description: "Nuxt and Nitro integration: a server route handler, the session in server routes, and cookies for server code. Use when adding Authward to a Nuxt or Nitro app: the server route, server middleware, the session in server routes, or cookies."
---

# @authward/nuxt

`@authward/nuxt` connects Authward to a Nuxt or Nitro app: it serves the auth routes, puts the user
and session on `event.context`, and forwards cookies from server code.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs (`@authward/node` is lazily
imported only for h3 v1 Node.js events, so edge and Cloudflare Workers bundles stay web-standard):
see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need
Nuxt 3, 4 or 5, or Nitro with h3 1.13 or later or h3 2. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/nuxt @authward/core
# or
npm install @authward/nuxt @authward/core
```

## Quick start

`server/utils/auth` is the file that exports `auth`, your Authward instance. If you don't have one
yet, start with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Serve the auth routes:

```ts
// server/api/auth/[...all].ts
import { nuxtHandler } from '@authward/nuxt'
import { auth } from '~~/server/utils/auth'

export default defineEventHandler(nuxtHandler(auth))
```

2. Read the session for every request:

```ts
// server/middleware/auth.ts
import { authContext } from '@authward/nuxt'
import { auth } from '~~/server/utils/auth'

export default defineEventHandler(authContext(auth))
```

3. Check the user in each protected route:

```ts
// server/api/me.ts
export default defineEventHandler((event) => {
  if (!event.context.user) throw createError({ statusCode: 401 })
  return event.context.user
})
```

## What's included

- `nuxtHandler(auth, options)`: serves every Authward route on Node.js and Web runtimes; lazily
  loads `@authward/node` only for h3 v1 Node.js events so edge and Cloudflare Workers bundles remain
  web-standard, and supports `{ trustProxy: true }` behind a trusted reverse proxy.
- `authContext(auth)`: server middleware populating `event.context.user` and `event.context.session`
  (`null` when signed out).
- `getSession(auth, event)`: reads the current session inside any Nitro event handler.
- `forwardCookies(event, response)`: copies `Set-Cookie` headers from `auth.api` calls
  (`asResponse: true`) onto the Nitro response.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Pass `{ trustProxy: true }` to `nuxtHandler` only behind a reverse proxy you control.
- Configure `advanced.ipAddressHeaders` in `createAuth` to the header your hosting platform or proxy
  sets so rate limits apply per visitor.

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
