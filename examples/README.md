# Examples

Working apps that use Authward, to run, read or copy. Start with a starter if you want an app of your
own, or with the example of your framework if you want to see how it connects.

## Before you start

You need Node.js 22.18 or later and pnpm 10. From the root of this repository, install and build the
packages once:

```sh
pnpm install
pnpm build
```

Then follow the README of the app you chose. Every app listens on port 3000, except the Worker on 8787.

The apps use the Authward packages from this workspace (`workspace:*` in `package.json`). To copy an
example outside this repository, replace each `workspace:*` entry with a published `@authward/*`
version from npm.

## Starters

Copy one of these to begin an app. Each has a real database with migrations, a sign-in form,
confirmation links printed in the terminal, and a `company` field of its own on the user.

| Starter                                            | Stack                                    |
| -------------------------------------------------- | ---------------------------------------- |
| [next-drizzle-app](next-drizzle-app/README.md)     | Next.js, Drizzle, SQLite file or Turso   |
| [express-prisma-app](express-prisma-app/README.md) | Express 5, Prisma 7, SQLite file         |
| [hono-d1-app](hono-d1-app/README.md)               | Cloudflare Workers, Hono, Drizzle and D1 |

In a project of your own, `npx @authward/cli init` writes the auth file, the routes and the schema
setup for your framework.

## One app per integration

These keep accounts in memory, so they need no database and lose their data when they stop. Set
`AUTH_SECRET` to use a fixed secret.

| Example                              | Shows                                                      |
| ------------------------------------ | ---------------------------------------------------------- |
| [next-app](next-app/README.md)       | `@authward/next` with the prebuilt React screens           |
| [vue-app](vue-app/README.md)         | `@authward/vue-ui` on Vite, with an Express server         |
| [express-app](express-app/README.md) | `@authward/node` with Express 5                            |
| [fastify-app](fastify-app/README.md) | `@authward/fastify`                                        |
| [koa-app](koa-app/README.md)         | `@authward/koa`                                            |
| [nestjs-app](nestjs-app/README.md)   | `@authward/nestjs`                                         |
| [hono-app](hono-app/README.md)       | `@authward/hono` on Node.js, and the admin dashboard       |
| [fetch-app](fetch-app/README.md)     | One web-standard `fetch` function on Node.js, Bun and Deno |

The Express, Fastify, Koa, NestJS, Hono and web-standard apps have two pages: `/` greets you when you
are signed in, and otherwise sends you to `/sign-in`, which is only a heading. Their READMEs show how
to sign up with `curl`. The Next.js and Vue apps have full screens.

## Run the tests

[`e2e`](e2e/README.md) holds Playwright tests that sign up, open a protected page, sign out and sign
in again in every app, starters included. They call the apps over HTTP, so no browser is needed:

```sh
pnpm install
pnpm build
pnpm --dir examples/next-app build
pnpm --dir examples/vue-app build
pnpm --dir examples/e2e test:e2e
```

The tests migrate, build and start the starters themselves. `pnpm --dir examples/e2e test:browser`
runs the Next.js app in Chromium, Firefox and WebKit, which Playwright has to download first. See
[`e2e/README.md`](e2e/README.md) for ports, single-project runs, and log locations.
