---
name: authward-passkey
description: "Passkey (WebAuthn) sign-in for Authward, built on SimpleWebAuthn. Use when adding passkey (WebAuthn) sign-in."
---

# @authward/passkey

`@authward/passkey` adds passkeys (WebAuthn) to an Authward app, so people sign in with a
fingerprint, face or device PIN. A passkey can be the whole sign-in, the second factor, or the check
before a sensitive change.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). Browsers allow
passkeys only on `https` sites and on `localhost`. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/passkey @authward/core @authward/client
# or
npm install @authward/passkey @authward/core @authward/client
```

## Quick start

1. Add the plugin to `createAuth`:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { passkey } from '@authward/passkey'

export const auth = createAuth({
  // ...
  plugins: [passkey({ rpID: 'example.com', rpName: 'Acme' })],
})
```

`rpID` is the domain the passkeys belong to. It defaults to the host of `baseURL`.

2. Create the `passkey` table:

```bash
npx @authward/cli generate   # Drizzle and Prisma. With Kysely, run `migrate`
```

3. Add and use passkeys in the browser. Both helpers return `{ data, error }`:

```ts
// auth-client.ts
import { createAuthClient } from '@authward/client'
import { addPasskey, passkeyClient, signInWithPasskey } from '@authward/passkey/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({ plugins: [passkeyClient()] })

// From a button on the account page, when signed in
export const savePasskey = () => addPasskey(authClient, { name: 'MacBook' })
// From a button on the sign-in page
export const usePasskey = () => signInWithPasskey(authClient)
```

## What's included

- `passkey(options)` adds registration, sign-in without a password, a passkey as the second factor,
  and a passkey check before a sensitive change. Its `signUp` option adds sign-up with an email link
  and a passkey.
- `@authward/passkey/client` has `passkeyClient` and the helpers that open the browser's prompt:
  `addPasskey`, `signInWithPasskey`, `signUpWithPasskey`, `removePasskey` and `syncPasskeys`.
- `browserSupportsWebAuthn` and `browserSupportsWebAuthnAutofill` say what the browser can do.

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

- references/passkey.md
