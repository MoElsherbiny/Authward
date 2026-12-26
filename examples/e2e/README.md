# End-to-end tests

Playwright suites that verify every example app and starter end to end: sign-up, email verification,
protected pages, sign-out, sign-in, admin dashboard step-up, passkeys, and two-factor
authentication.

## Prerequisites

From the root of this repository, with Node.js 22.18 or later and pnpm 10, install dependencies and
build the workspace packages plus the two apps that run from a production build:

```sh
pnpm install
pnpm build
pnpm --dir examples/next-app build
pnpm --dir examples/vue-app build
```

## Suites

### HTTP suite (`test:e2e`)

Runs [`tests/auth-flow.spec.ts`](tests/auth-flow.spec.ts),
[`tests/admin-dashboard.spec.ts`](tests/admin-dashboard.spec.ts), and
[`tests/starters.spec.ts`](tests/starters.spec.ts) using Playwright's HTTP request client
([`playwright.config.ts`](playwright.config.ts)). No browser download is required, and Playwright
starts, migrates, and builds each starter automatically.

```sh
pnpm --dir examples/e2e test:e2e
```

### Browser suite (`test:browser`)

Runs [`browser/sign-in-ui.spec.ts`](browser/sign-in-ui.spec.ts) and
[`browser/second-factor.spec.ts`](browser/second-factor.spec.ts) against `examples/next-app` in real
Chromium, Firefox, and WebKit browsers
([`playwright.browser.config.ts`](playwright.browser.config.ts)). Passkey virtual authenticator
tests run in Chromium.

Download the Playwright browsers once if you have not already, then run the suite:

```sh
pnpm --dir examples/e2e exec playwright install
pnpm --dir examples/e2e test:browser
```

## Running a single project

Pass `--project=<name>` to run only one example app or browser:

```sh
# One app in the HTTP suite (e.g. next, hono, next-drizzle, hono-d1)
pnpm --dir examples/e2e test:e2e -- --project=next

# One browser in the browser suite (chromium, firefox, or webkit)
pnpm --dir examples/e2e test:browser -- --project=chromium
```

## Ports

The HTTP suite uses ports `4101`–`4113` (`4109`–`4110` are unassigned), and the browser suite uses
port `4115`:

| Project                           | App directory                                           | Port   | Suite   | Ready check     |
| --------------------------------- | ------------------------------------------------------- | ------ | ------- | --------------- |
| `express`                         | [`express-app`](../express-app/README.md)               | `4101` | HTTP    | `/sign-in`      |
| `fastify`                         | [`fastify-app`](../fastify-app/README.md)               | `4102` | HTTP    | `/sign-in`      |
| `hono`                            | [`hono-app`](../hono-app/README.md)                     | `4103` | HTTP    | `/sign-in`      |
| `nestjs`                          | [`nestjs-app`](../nestjs-app/README.md)                 | `4104` | HTTP    | `/sign-in`      |
| `next`                            | [`next-app`](../next-app/README.md)                     | `4105` | HTTP    | `/auth/sign-in` |
| `koa`                             | [`koa-app`](../koa-app/README.md)                       | `4106` | HTTP    | `/sign-in`      |
| `fetch`                           | [`fetch-app`](../fetch-app/README.md)                   | `4107` | HTTP    | `/sign-in`      |
| `vue`                             | [`vue-app`](../vue-app/README.md)                       | `4108` | HTTP    | `/sign-in`      |
| `next-drizzle`                    | [`next-drizzle-app`](../next-drizzle-app/README.md)     | `4111` | HTTP    | `/sign-in`      |
| `express-prisma`                  | [`express-prisma-app`](../express-prisma-app/README.md) | `4112` | HTTP    | `/sign-in`      |
| `hono-d1`                         | [`hono-d1-app`](../hono-d1-app/README.md)               | `4113` | HTTP    | `/sign-in`      |
| `chromium` / `firefox` / `webkit` | [`next-app`](../next-app/README.md)                     | `4115` | Browser | `/auth/sign-in` |

For `hono`, the config automatically sets `SEED_DEMO=1` and `DEMO_ADMIN_PASSWORD` so the admin
dashboard test can sign in as the seeded admin. For starters, it generates a per-run `AUTH_SECRET`
and points `DATABASE_URL` at an isolated local SQLite file (`e2e.db`).

## Logs and failure artifacts

- **Starter server logs:** `test-results-logs/<project>.log` (created by
  [`start-logged.mjs`](start-logged.mjs)). `starters.spec.ts` reads these logs to extract the email
  verification link printed on localhost, and you can inspect them when debugging a failing starter
  startup or migration.
- **Playwright traces, screenshots, and CI reports:** `test-results/` (traces are retained and
  screenshots are captured on failure in the browser suite; CircleCI JUnit reports are written to
  `test-results/junit.xml` and `test-results/browser-junit.xml`).

## Related pages

- [All examples](../README.md)
- [Testing guide](../../docs/TESTING.md)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
