---
name: authward-sveltekit
description: "SvelteKit integration: a handle hook, the session in locals, and cookies for form actions. Use when adding Authward to a SvelteKit app: the handle hook, the session in locals, or cookies in form actions."
---

# @authward/sveltekit

`@authward/sveltekit` connects Authward to a SvelteKit app: one `handle` hook serves the auth routes
and puts the user and session in `event.locals`.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need
SvelteKit 2 or 3. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/sveltekit @authward/core
# or
npm install @authward/sveltekit @authward/core
```

## Quick start

`$lib/server/auth` is the file that exports `auth`, your Authward instance. If you don't have one
yet, start with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Add the hook:

```ts
// src/hooks.server.ts
import { building } from '$app/environment'
import { authHandle } from '@authward/sveltekit'
import { auth } from '$lib/server/auth'

export const handle = authHandle(auth, { building })
```

2. Give `locals` its types:

```ts
// src/app.d.ts
import type { AuthLocals } from '@authward/sveltekit'
import type { auth } from '$lib/server/auth'

declare global {
  namespace App {
    interface Locals extends AuthLocals<typeof auth.options> {}
  }
}
```

3. Check the user in each protected page:

```ts
// src/routes/account/+page.server.ts
import { redirect } from '@sveltejs/kit'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) redirect(303, '/sign-in')
  return { user: locals.user }
}
```

Apple sign-in and SAML post a form from the provider's site, which this framework refuses by
default. If you use one of them, read [Forms from other sites and
servers](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/fullstack.md#forms-from-other-sites-and-servers)
first.

## What's included

- `authHandle(auth, { building, loadSession })`: serves every route under `basePath`, populates
  `event.locals.user` and `event.locals.session` (`null` when signed out), skips session reads
  during prerendering, and composes cleanly with `sequence` from `@sveltejs/kit/hooks`.
- `getSession(auth, request, cookies)`: reads the current session on demand in server loaders or
  endpoints. Without `cookies` it never extends the session.
- `forwardCookies(cookies, response)`: writes `Set-Cookie` headers from `auth.api` calls
  (`asResponse: true`) into SvelteKit's cookie store inside form actions.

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
