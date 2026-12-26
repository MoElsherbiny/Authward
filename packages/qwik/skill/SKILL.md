---
name: authward-qwik
description: "Qwik City integration: an endpoint, a plugin that shares the session, and cookies for actions. Use when adding Authward to a Qwik City app: the auth endpoint, the plugin that shares the session, loaders or actions."
---

# @authward/qwik

`@authward/qwik` connects Authward to a Qwik City app: it serves the auth routes, shares the session
with loaders, and forwards cookies from actions.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need
Qwik City 1.13 or a later 1.x. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/qwik @authward/core
# or
npm install @authward/qwik @authward/core
```

## Quick start

`~/lib/auth` is the file that exports `auth`, your Authward instance. If you don't have one yet,
start with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Serve the auth routes:

```ts
// src/routes/api/auth/[...auth]/index.ts
import { authEndpoint } from '@authward/qwik'
import { auth } from '~/lib/auth'

export const onRequest = authEndpoint(auth)
```

2. Read the session once for every request:

```ts
// src/routes/plugin@auth.ts
import { authPlugin } from '@authward/qwik'
import { auth } from '~/lib/auth'

export const onRequest = authPlugin(auth)
```

3. Check the user in each protected route:

```ts
// src/routes/account/index.tsx
import { routeLoader$ } from '@builder.io/qwik-city'
import { sessionFrom } from '@authward/qwik'
import type { auth } from '~/lib/auth'

export const useUser = routeLoader$((event) => {
  const data = sessionFrom<typeof auth.options>(event)
  if (!data) throw event.redirect(302, '/sign-in')
  return data.user
})
```

Apple sign-in and SAML post a form from the provider's site, which this framework refuses by
default. If you use one of them, read [Forms from other sites and
servers](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/fullstack.md#forms-from-other-sites-and-servers)
first.

## What's included

- `authEndpoint(auth)`: serves every Authward route from a single Qwik City catch-all endpoint.
- `authPlugin(auth)`: reads the session once per request and stores it in Qwik City's `sharedMap`
  (`SESSION_KEY`).
- `sessionFrom(event)` and `getSession(auth, request, cookie)`: typed session access in
  `routeLoader$` and server routes.
- `forwardCookies(event.cookie, response)`: copies `Set-Cookie` headers from `auth.api` calls
  (`asResponse: true`) inside a `routeAction$`.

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
