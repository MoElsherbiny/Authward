# Authward

Authentication for TypeScript. It keeps users in your own database, runs on any JavaScript runtime and
works with any framework.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6.svg)
![Runtimes](https://img.shields.io/badge/runs%20on-Node.js%20%7C%20Bun%20%7C%20Deno%20%7C%20Workers-success.svg)
[![Contributions welcome](https://img.shields.io/badge/contributions-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Get started](docs/getting-started.md) · [Documentation](docs/README.md) ·
[Website](https://authward.buildwithsherbo.com/docs) · [Examples](examples/README.md) ·
[Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md)

## Why Authward

- **Your data stays yours.** Users and sessions live in your database, through Drizzle, Prisma,
  Kysely or MongoDB. There is no hosted service and no price per user.
- **Runs anywhere.** The core uses only the web standards `Request`, `Response` and Web Crypto, so the
  same code works on Node.js, Bun, Deno and Cloudflare Workers.
- **Safe defaults.** Session tokens are stored hashed, cookies are signed, and CSRF checks, rate
  limits and lockout are on from the start. A wrong option stops the app with a clear message.
- **Notices unusual sign-ins.** Risk checks can ask for a code, or refuse, when the device, country or
  travel time looks wrong.
- **Add only what you need.** Two-factor, passkeys, organizations, SSO and more are plugins.
- **Typed from server to browser.** The client learns its methods from your server config.

## Quick start

In an existing project, let the CLI detect your stack and scaffold the files:

```bash
npx @authward/cli init
```

It asks which framework and database you use, previews every change, then installs the packages and
writes the files. Or install the packages manually (shown here for Next.js and Drizzle):

```bash
pnpm add @authward/core @authward/drizzle @authward/plugins @authward/next @authward/client
```

To walk through every step from scratch, follow the
[getting started tutorial](docs/getting-started.md), or read on.

**1. Set up the server.**

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { drizzleAdapter } from '@authward/drizzle'
import { twoFactor } from '@authward/plugins'
import { db } from './db' // your Drizzle instance

export const auth = createAuth({
  // Reads AUTH_SECRET and AUTH_URL from the environment.
  database: drizzleAdapter(db, { provider: 'pg' }),
  emailAndPassword: { enabled: true },
  plugins: [twoFactor({ issuer: 'Acme' })],
})
```

**2. Mount the routes.** This is Next.js; [every framework](docs/api/integrations.md) has its own
short version.

```ts
// app/api/auth/[...all]/route.ts
import { toNextJsHandler } from '@authward/next'
import { auth } from '@/auth'

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = toNextJsHandler(auth)
```

**3. Create the tables,** the ones of your plugins included.

```bash
npx @authward/cli generate
```

**4. Sign people in** from the browser.

```ts
import { createAuthClient } from '@authward/client/react'
import type { auth } from './auth' // types only, no server code

export const authClient = createAuthClient<typeof auth>()

const { data, error } = await authClient.signIn.email({ email, password })
```

**5. Read the session** on the server.

In a Next.js Server Component:

```ts
import { getSession } from '@authward/next'
import { headers } from 'next/headers'
import { auth } from '@/auth'

const session = await getSession(auth, await headers()) // null when signed out
```

Or from any Web-standard `Request` (Hono, Cloudflare Workers, Express, and others):

```ts
const session = await auth.api.getSession({ headers: request.headers }) // null when signed out
```

## Features

| Area               | What you get                                                                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sign-in            | [Email and password](docs/api/email-password.md), [30 social providers](docs/api/social.md), [passkeys](docs/api/passkey.md), [magic links, emailed and texted codes](docs/api/passwordless.md)         |
| Account protection | [Two-factor, trusted devices, risk checks, CAPTCHA, breached passwords](docs/api/plugins.md), [audit log](docs/api/audit-log.md)                                                                        |
| Teams              | [Organizations, roles and invitations](docs/api/organization.md), [admin API](docs/api/admin.md), [admin dashboard](docs/api/dashboard.md)                                                              |
| Enterprise         | [OpenID Connect SSO](docs/api/sso.md), [SAML](docs/api/saml.md), [SCIM](docs/api/scim.md), [a setup page for your customer's IT team](docs/api/sso-setup.md)                                            |
| Machines and APIs  | [API keys](docs/api/api-key.md), [JWTs](docs/api/jwt.md), [your own OpenID provider](docs/api/oidc-provider.md), [MCP servers](docs/api/mcp.md), [CLI and TV sign-in](docs/api/device-authorization.md) |
| Screens            | [Ready pages](docs/api/ui.md) for React, Vue, Solid, Svelte, Angular and React Native, in six languages (`en`, `ar`, `de`, `es`, `fr`, `pt`), with [email templates](docs/api/email-templates.md)       |
| Running it         | [Webhooks](docs/api/webhooks.md), [Stripe billing](docs/api/stripe.md), [privacy tools](docs/api/privacy.md), [logs, traces and metrics](docs/api/observability.md), [devtools](docs/api/devtools.md)   |
| Moving in          | [Import users](docs/guides/migrating.md) from Better Auth, Auth.js, Clerk, Supabase, Firebase or Auth0, and keep their passwords                                                                        |

## Packages

All packages share one version. Most apps use four or five of them:

- **The server:** [`core`](packages/core/README.md)
- **A database:** [`drizzle`](packages/drizzle/README.md), [`prisma`](packages/prisma/README.md), [`kysely`](packages/kysely/README.md), [`mongodb`](packages/mongodb/README.md), [`workers`](packages/workers/README.md), [`memory`](packages/memory/README.md)
- **A framework:** [`next`](packages/next/README.md), [`node`](packages/node/README.md), [`fastify`](packages/fastify/README.md), [`nestjs`](packages/nestjs/README.md), [`hono`](packages/hono/README.md), [`koa`](packages/koa/README.md), [`elysia`](packages/elysia/README.md), [`adonisjs`](packages/adonisjs/README.md), [`sveltekit`](packages/sveltekit/README.md), [`astro`](packages/astro/README.md), [`nuxt`](packages/nuxt/README.md), [`react-router`](packages/react-router/README.md), [`tanstack-start`](packages/tanstack-start/README.md), [`solid-start`](packages/solid-start/README.md), [`qwik`](packages/qwik/README.md)
- **The browser and apps:** [`client`](packages/client/README.md), [`angular`](packages/angular/README.md), [`expo`](packages/expo/README.md), [`desktop`](packages/desktop/README.md)
- **Ready screens:** [`react-ui`](packages/react-ui/README.md), [`vue-ui`](packages/vue-ui/README.md), [`solid-ui`](packages/solid-ui/README.md), [`svelte-ui`](packages/svelte-ui/README.md), [`angular-ui`](packages/angular-ui/README.md), [`native-ui`](packages/native-ui/README.md), [`ui-core`](packages/ui-core/README.md)
- **Plugins:** [`plugins`](packages/plugins/README.md), [`passkey`](packages/passkey/README.md), [`jwt`](packages/jwt/README.md), [`saml`](packages/saml/README.md), [`stripe`](packages/stripe/README.md), [`dashboard`](packages/dashboard/README.md)
- **Tools:** [`cli`](packages/cli/README.md), [`email-templates`](packages/email-templates/README.md), [`migrate`](packages/migrate/README.md), [`devtools`](packages/devtools/README.md), [`test-utils`](packages/test-utils/README.md)

Each name is published as `@authward/<name>`.
[Compatibility](docs/reference/compatibility.md) lists the versions of each framework and database
library that work.

## Run an example from source

You need Node.js 22.18 or newer and pnpm 10.

```bash
git clone https://github.com/MoElsherbiny/Authward.git
cd Authward
pnpm install
pnpm build
pnpm --dir examples/vue-app build
pnpm --dir examples/vue-app start
```

Open <http://localhost:3000>. The [examples](examples/README.md) cover ten more setups, three of them
with a real database.

## Documentation

- **New here?** [Getting started](docs/getting-started.md)
- **Looking something up?** [Options](docs/reference/options.md), [endpoints](docs/reference/endpoints.md),
  [error codes](docs/reference/errors.md) and [the rest of the docs](docs/README.md)
- **Stuck?** [Troubleshooting](docs/TROUBLESHOOTING.md) and [support](SUPPORT.md)
- **Using an AI coding agent?** `npx @authward/cli skills add` gives it the docs of your packages

## Security

Please report security problems privately, as [SECURITY.md](SECURITY.md) describes. The
[threat model](docs/security/threat-model.md) says what Authward protects against and how each
protection is tested, and the [ASVS checklist](docs/security/asvs.md) covers OWASP ASVS 5.0 levels 1
and 2. Both come from our internal security self-review and automated attack test suite rather than
an independent external audit.

## Contributing

Contributions of every size are welcome, from a clearer sentence to a new plugin, and you don't need
to know the whole codebase. [CONTRIBUTING.md](CONTRIBUTING.md) takes you from a clone to a pull
request. By taking part you agree to the [code of conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE) © 2026 Mohamed Elsherbiny and Authward contributors.
