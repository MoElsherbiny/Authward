---
name: authward-client
description: "Typed client for browsers and apps, with framework bindings. Use when calling Authward from a browser or app: createAuthClient, useSession and the React, Vue, Solid or Svelte bindings."
---

# @authward/client

`@authward/client` calls your Authward server from a browser, a server render or a native app, with
every method and result typed from the server itself. It has bindings for React, Vue, Svelte and
Solid, and works without a framework.

## Install

You need a server that runs
[`@authward/core`](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).
The code uses only web-standard APIs, so it runs in browsers, server renders, React Native,
Node.js 22.18 or later, Bun, Deno and Cloudflare Workers. The framework bindings are optional: React
18 or 19 for `@authward/client/react`, Vue 3.4 or later for `@authward/client/vue`, and Solid 1.8 or
2 for `@authward/client/solid`; `@authward/client/svelte` uses Svelte's standard store contract and
requires no extra peer dependency. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/client
# or
npm install @authward/client
```

`@authward/core` is optional on the client side: install it only if you import `typeof auth` from a
server file in the same project.

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Create the client. The type-only import gives it the types of your server and puts no server code
   in the browser:

```ts
// auth-client.ts
import { createAuthClient } from '@authward/client/react'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>()
```

The import is `@authward/client/vue`, `/svelte` or `/solid` for the other bindings, and
`@authward/client` without one. Pass `baseURL` when the server is on another origin.

2. Use it. Methods return `{ data, error }` and don't throw for an HTTP error:

```tsx
import { authClient } from './auth-client'

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await authClient.signIn.email({ email, password })
  if (error) console.log(error.code, error.message)
}

export function Profile() {
  const { data: session, isPending } = authClient.useSession()
  return isPending ? null : <p>{session?.user.name ?? 'Signed out'}</p>
}
```

## What's included

- A method for every endpoint, plugins included: `/sign-in/email` is `authClient.signIn.email`.
- `{ data, error }` from every call. A network failure has status `0` and the code `NETWORK_ERROR`.
- Your own fields and plugin fields, typed in results, in `useSession` and in the sign-up body.
- One shared session store. It loads on first use, refetches when the tab gets focus, and follows
  sign-in and sign-out in other tabs.
- The session in each framework's own form: the `useSession` hook in React, a ref in Vue, an
  accessor in Solid, and a `session` store in Svelte.
- `useSession(session)` renders a session your server already read. The store never loads during a
  server render unless you ask it to.
- `@authward/client/one-tap`: `googleOneTap(client, options)` and `disableOneTapAutoSelect()` for
  browser Google One Tap sign-in with cryptographic nonce verification.
- Options: `baseURL`, `basePath` (default `/api/auth`), `fetch`, `headers`, `refetchOnFocus` and
  `plugins`.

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

- references/client.md
