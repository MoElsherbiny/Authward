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

## Documentation

- [SAML single sign-on](https://authward.buildwithsherbo.com/docs/plugins/saml)
- [SAML reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/saml.md)
- [Setup for each identity provider](https://github.com/MoElsherbiny/Authward/blob/main/docs/guides/identity-providers/README.md)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
