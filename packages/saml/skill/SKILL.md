---
name: authward-saml
description: "SAML 2.0 single sign-on for Authward, built on node-saml. Use when a customer signs in through a SAML identity provider such as Okta, Entra ID or Google Workspace."
---

# @authward/saml

`@authward/saml` lets your business customers sign in to your app through their own SAML 2.0
identity provider, such as Okta, Microsoft Entra ID, Google Workspace, ADFS, PingFederate, OneLogin
or JumpCloud.

## Install

You need Node.js 22.18 or later, and the `organization` and `sso` plugins from `@authward/plugins`.
The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/saml @authward/core @authward/plugins
# or
npm install @authward/saml @authward/core @authward/plugins
```

The browser example below also needs `@authward/client`.

## Quick start

1. Add the plugins. Each connection belongs to an organization, and `sso` checks who owns the email
   domain:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { organization, sso } from '@authward/plugins'
import { saml } from '@authward/saml'

export const auth = createAuth({
  // ...
  plugins: [organization(), sso(), saml({ assignableRoles: ['member', 'admin'] })],
})
```

2. Create the tables:

```bash
npx @authward/cli generate   # Drizzle and Prisma. With Kysely, run `migrate`
```

3. Verify the customer's domain and create their connection on your server, as [Set it up for a
customer](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/saml.md#set-it-up-for-a-customer)
   shows.

4. Send people to their identity provider by work email:

```ts
// auth-client.ts
import { createAuthClient } from '@authward/client'
import { samlClient } from '@authward/saml/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({ plugins: [samlClient()] })

export const signInWithCompany = (email: string) =>
  authClient.signIn.saml({ email, callbackURL: '/dashboard' })
```

## What's included

- `saml(options)` serves the two addresses each customer's IT team needs,
  `/saml/metadata/:providerId` and `/saml/acs/:providerId`, under `/api/auth`.
- Server-only calls manage connections: `createSamlConnection`, `parseSamlMetadata`,
  `listSamlConnections`, `updateSamlConnection` and `deleteSamlConnection`.
- `samlClient()` in `@authward/saml/client` adds `signIn.saml` to the client.
- It accepts only assertions signed with SHA-256 or stronger, accepts each one once, and ties the
  answer to the browser that asked.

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

- references/saml.md
