---
name: authward-astro
description: "Astro integration: an API route, middleware that puts the session in locals, and cookies for actions. Use when adding Authward to an Astro site: the auth API route, middleware, the session in locals, or cookies in actions."
---

# @authward/astro

`@authward/astro` connects Authward to an Astro site with on-demand pages: it serves the auth
routes, puts the user and session in `Astro.locals`, and forwards cookies from actions.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need
Astro 5, 6 or 7, with an adapter for on-demand rendering. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/astro @authward/core
# or
npm install @authward/astro @authward/core
```

## Quick start

`src/lib/auth` is the file that exports `auth`, your Authward instance. If you don't have one yet,
start with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Serve the auth routes:

```ts
// src/pages/api/auth/[...all].ts
import { astroHandler } from '@authward/astro'
import { auth } from '../../../lib/auth'

export const prerender = false
export const ALL = astroHandler(auth)
```

2. Read the session for every on-demand page:

```ts
// src/middleware.ts
import { authMiddleware } from '@authward/astro'
import { auth } from './lib/auth'

export const onRequest = authMiddleware(auth)
```

3. Check the user in each protected page:

```astro
---
// src/pages/account.astro
export const prerender = false
if (!Astro.locals.user) return Astro.redirect('/sign-in')
---

<h1>Hello {Astro.locals.user.name}</h1>
```

Apple sign-in and SAML post a form from the provider's site, which this framework refuses by
default. If you use one of them, read [Forms from other sites and
servers](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/fullstack.md#forms-from-other-sites-and-servers)
first.

## What's included

- `astroHandler(auth)`: serves every Authward endpoint from a single catch-all route.
- `authMiddleware(auth)`: sets `Astro.locals.user` and `Astro.locals.session` (`null` when signed
  out), skipping prerendered pages and auth routes.
- `AuthLocals<typeof auth.options>`: TypeScript type to extend `App.Locals` in `src/env.d.ts`.
- `getSession(auth, request, cookies)`: reads the session in page frontmatter or API routes. Without
  `cookies` it never extends the session.
- `forwardCookies(context.cookies, response)`: copies `Set-Cookie` headers from `auth.api` calls
  (`asResponse: true`) into Astro's cookie store.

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
