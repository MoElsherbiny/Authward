# Authward

Authentication for TypeScript. It keeps users in your own database, runs on any JavaScript runtime and
works with any framework.

[![npm version](https://img.shields.io/npm/v/%40authward%2Fcore.svg?label=npm)](https://www.npmjs.com/package/@authward/core)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6.svg)
![Runtimes](https://img.shields.io/badge/runs%20on-Node.js%20%7C%20Bun%20%7C%20Deno%20%7C%20Workers-success.svg)
[![Contributions welcome](https://img.shields.io/badge/contributions-welcome-brightgreen.svg)](CONTRIBUTING.md)

[Get started](docs/getting-started.md) · [Documentation](docs/README.md) ·
[Website](https://authward.buildwithsherbo.com/docs) · [Packages](#packages) ·
[Examples](examples/README.md) · [Contributing](CONTRIBUTING.md) · [Roadmap](ROADMAP.md)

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

Every package is [on npm](https://www.npmjs.com/org/authward), and all share one version. Most apps
use four or five of them: `core`, a database, a framework, `client` and `plugins`.
[Compatibility](docs/reference/compatibility.md) lists the versions of each framework and database
library that work.

Jump to: [Server and database](#server-and-database) ·
[Framework](#framework) ·
[Browser, mobile and desktop](#browser-mobile-and-desktop) ·
[Ready screens](#ready-screens) ·
[Plugins](#plugins) ·
[Tools](#tools)

### Server and database

Every app needs `core` and one database adapter.

| Package on npm                                                         | What it is for                                                             | Guide                                |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------ |
| [`@authward/core`](https://www.npmjs.com/package/@authward/core)       | The auth engine: sessions, email and password, social sign-in, rate limits | [README](packages/core/README.md)    |
| [`@authward/drizzle`](https://www.npmjs.com/package/@authward/drizzle) | Drizzle ORM: PostgreSQL, MySQL, SQLite and Cloudflare D1                   | [README](packages/drizzle/README.md) |
| [`@authward/prisma`](https://www.npmjs.com/package/@authward/prisma)   | Prisma: PostgreSQL, MySQL, SQLite, SQL Server and CockroachDB              | [README](packages/prisma/README.md)  |
| [`@authward/kysely`](https://www.npmjs.com/package/@authward/kysely)   | Kysely: PostgreSQL, MySQL, SQLite and SQL Server, with migrations          | [README](packages/kysely/README.md)  |
| [`@authward/mongodb`](https://www.npmjs.com/package/@authward/mongodb) | MongoDB, through its official driver                                       | [README](packages/mongodb/README.md) |
| [`@authward/workers`](https://www.npmjs.com/package/@authward/workers) | Cloudflare Workers: D1, KV sessions and Durable Objects                    | [README](packages/workers/README.md) |
| [`@authward/memory`](https://www.npmjs.com/package/@authward/memory)   | Data kept in memory, for tests, demos and prototypes                       | [README](packages/memory/README.md)  |

### Framework

Pick the one your server runs on.

| Package on npm                                                                       | What it is for                   | Guide                                       |
| ------------------------------------------------------------------------------------ | -------------------------------- | ------------------------------------------- |
| [`@authward/next`](https://www.npmjs.com/package/@authward/next)                     | Next.js App Router               | [README](packages/next/README.md)           |
| [`@authward/node`](https://www.npmjs.com/package/@authward/node)                     | `node:http`, Express and Connect | [README](packages/node/README.md)           |
| [`@authward/fastify`](https://www.npmjs.com/package/@authward/fastify)               | Fastify                          | [README](packages/fastify/README.md)        |
| [`@authward/nestjs`](https://www.npmjs.com/package/@authward/nestjs)                 | NestJS                           | [README](packages/nestjs/README.md)         |
| [`@authward/hono`](https://www.npmjs.com/package/@authward/hono)                     | Hono                             | [README](packages/hono/README.md)           |
| [`@authward/koa`](https://www.npmjs.com/package/@authward/koa)                       | Koa                              | [README](packages/koa/README.md)            |
| [`@authward/elysia`](https://www.npmjs.com/package/@authward/elysia)                 | Elysia                           | [README](packages/elysia/README.md)         |
| [`@authward/adonisjs`](https://www.npmjs.com/package/@authward/adonisjs)             | AdonisJS                         | [README](packages/adonisjs/README.md)       |
| [`@authward/sveltekit`](https://www.npmjs.com/package/@authward/sveltekit)           | SvelteKit                        | [README](packages/sveltekit/README.md)      |
| [`@authward/astro`](https://www.npmjs.com/package/@authward/astro)                   | Astro                            | [README](packages/astro/README.md)          |
| [`@authward/nuxt`](https://www.npmjs.com/package/@authward/nuxt)                     | Nuxt and Nitro                   | [README](packages/nuxt/README.md)           |
| [`@authward/react-router`](https://www.npmjs.com/package/@authward/react-router)     | React Router 7 and 8, and Remix  | [README](packages/react-router/README.md)   |
| [`@authward/tanstack-start`](https://www.npmjs.com/package/@authward/tanstack-start) | TanStack Start                   | [README](packages/tanstack-start/README.md) |
| [`@authward/solid-start`](https://www.npmjs.com/package/@authward/solid-start)       | SolidStart                       | [README](packages/solid-start/README.md)    |
| [`@authward/qwik`](https://www.npmjs.com/package/@authward/qwik)                     | Qwik City                        | [README](packages/qwik/README.md)           |

### Browser, mobile and desktop

| Package on npm                                                         | What it is for                                                               | Guide                                |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------ |
| [`@authward/client`](https://www.npmjs.com/package/@authward/client)   | Typed client for browsers, with React, Vue, Svelte and Solid bindings        | [README](packages/client/README.md)  |
| [`@authward/angular`](https://www.npmjs.com/package/@authward/angular) | Angular session signal, route guards and HTTP interceptor                    | [README](packages/angular/README.md) |
| [`@authward/expo`](https://www.npmjs.com/package/@authward/expo)       | React Native and Expo: secure storage, passkeys and biometric unlock         | [README](packages/expo/README.md)    |
| [`@authward/desktop`](https://www.npmjs.com/package/@authward/desktop) | Electron and Tauri: sign-in in the system browser, tokens in the OS keychain | [README](packages/desktop/README.md) |

### Ready screens

Sign-in, account and organization pages, with themes, dark mode and right-to-left support.

| Package on npm                                                               | What it is for                                          | Guide                                   |
| ---------------------------------------------------------------------------- | ------------------------------------------------------- | --------------------------------------- |
| [`@authward/react-ui`](https://www.npmjs.com/package/@authward/react-ui)     | React                                                   | [README](packages/react-ui/README.md)   |
| [`@authward/vue-ui`](https://www.npmjs.com/package/@authward/vue-ui)         | Vue                                                     | [README](packages/vue-ui/README.md)     |
| [`@authward/solid-ui`](https://www.npmjs.com/package/@authward/solid-ui)     | Solid                                                   | [README](packages/solid-ui/README.md)   |
| [`@authward/svelte-ui`](https://www.npmjs.com/package/@authward/svelte-ui)   | Svelte 5                                                | [README](packages/svelte-ui/README.md)  |
| [`@authward/angular-ui`](https://www.npmjs.com/package/@authward/angular-ui) | Angular                                                 | [README](packages/angular-ui/README.md) |
| [`@authward/native-ui`](https://www.npmjs.com/package/@authward/native-ui)   | React Native                                            | [README](packages/native-ui/README.md)  |
| [`@authward/ui-core`](https://www.npmjs.com/package/@authward/ui-core)       | The flows without any markup, to build your own screens | [README](packages/ui-core/README.md)    |

### Plugins

| Package on npm                                                             | What it is for                                                                                  | Guide                                  |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------- |
| [`@authward/plugins`](https://www.npmjs.com/package/@authward/plugins)     | Two-factor, trusted devices, risk checks, organizations, SSO, SCIM, API keys, webhooks and more | [README](packages/plugins/README.md)   |
| [`@authward/passkey`](https://www.npmjs.com/package/@authward/passkey)     | Passkey (WebAuthn) sign-in                                                                      | [README](packages/passkey/README.md)   |
| [`@authward/jwt`](https://www.npmjs.com/package/@authward/jwt)             | JWTs and a JWKS endpoint, and your own OpenID provider                                          | [README](packages/jwt/README.md)       |
| [`@authward/saml`](https://www.npmjs.com/package/@authward/saml)           | SAML 2.0 single sign-on                                                                         | [README](packages/saml/README.md)      |
| [`@authward/stripe`](https://www.npmjs.com/package/@authward/stripe)       | Stripe subscriptions for users and organizations                                                | [README](packages/stripe/README.md)    |
| [`@authward/dashboard`](https://www.npmjs.com/package/@authward/dashboard) | An admin dashboard you mount at a route                                                         | [README](packages/dashboard/README.md) |

### Tools

| Package on npm                                                                         | What it is for                                                               | Guide                                        |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------- |
| [`@authward/cli`](https://www.npmjs.com/package/@authward/cli)                         | Set up a project, generate schemas, run migrations and check your config     | [README](packages/cli/README.md)             |
| [`@authward/email-templates`](https://www.npmjs.com/package/@authward/email-templates) | Email templates in English and Arabic, and email senders                     | [README](packages/email-templates/README.md) |
| [`@authward/migrate`](https://www.npmjs.com/package/@authward/migrate)                 | Import users from Better Auth, Auth.js, Clerk, Supabase, Firebase or Auth0   | [README](packages/migrate/README.md)         |
| [`@authward/devtools`](https://www.npmjs.com/package/@authward/devtools)               | A browser panel with the session, cookies and recent events, for development | [README](packages/devtools/README.md)        |
| [`@authward/test-utils`](https://www.npmjs.com/package/@authward/test-utils)           | Helpers to test your app, and suites to test your own adapter                | [README](packages/test-utils/README.md)      |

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
