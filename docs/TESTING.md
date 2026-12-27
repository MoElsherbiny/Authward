# Testing & QA Guide

This page says which kinds of tests the repository has, where each one goes, and how to run them. If
you came to test an app that uses Authward, read
[Testing your app](guides/testing-your-app.md) instead.

Write the failing test first, then the smallest change that makes it pass. Name a test after the
behavior, such as `rejects a tampered cookie`.

## 1. Test taxonomy & placement

Most changes need only the first two rows.

| Kind           | Where                                                       | What it covers                                                     |
| -------------- | ----------------------------------------------------------- | ------------------------------------------------------------------ |
| Unit           | `packages/<pkg>/src/**/*.test.{ts,tsx}`, next to the code   | Helpers, parsers, validators, state machines                       |
| Integration    | `packages/<pkg>/test/**/*.test.{ts,tsx}`                    | Whole flows over `auth.handler` and `auth.api`, on `memoryAdapter` |
| Attack         | `packages/core/test/attacks/`, `packages/plugins/test/`     | Forged requests, redirects, replayed tokens, reaching others' data |
| Fuzz           | `test/fuzz*` in `core`, `jwt`, `passkey`, `plugins`, `saml` | Random input for every parser of untrusted data, with `fast-check` |
| Conformance    | `packages/test-utils/src/`                                  | The suites every adapter and framework integration must pass       |
| UI             | `packages/*-ui/test/`, `tooling/ui-tests/`                  | Accessibility with `axe-core`, and the same markup as React        |
| Types          | `expectTypeOf` in ordinary `*.test.ts` files                | Inferred types of plugins and the client                           |
| Real databases | Adapter packages and `tooling/database-tests/`              | PostgreSQL, MySQL, SQL Server, MongoDB, SQLite                     |
| Latency        | `packages/core/bench/`                                      | The median time of `get-session` and sign-in                       |
| Mutation       | `packages/core/stryker.config.json`                         | Whether core's tests notice when its security code changes         |
| End to end     | `examples/e2e/`                                             | The example apps, over HTTP and in real browsers                   |

## 2. Running tests locally

While you work, run one package or one file:

```bash
pnpm --filter @authward/core test
pnpm --filter @authward/core exec vitest run test/attacks/tokens.test.ts
pnpm --filter @authward/plugins exec vitest run -t "cannot remove or promote a member"
```

Before you push, run everything:

```bash
pnpm test        # every package and tool
pnpm typecheck   # includes the type tests
```

The slower suites run in CI. Run one by hand when your change touches it:

```bash
pnpm build
pnpm test:coverage                          # coverage floors
pnpm --filter @authward/core bench          # latency budgets
pnpm --filter @authward/core test:mutation  # mutation tests

# The example apps over HTTP. No browser is needed.
pnpm --dir examples/next-app build
pnpm --dir examples/vue-app build
pnpm --dir examples/e2e test:e2e

# The Next.js example in Chromium, Firefox and WebKit
pnpm --dir examples/e2e exec playwright install
pnpm --dir examples/e2e test:browser
```

> **Windows PowerShell 5.1:** it has no `&&`. Run commands one at a time, or separate them with `;`
> and check `$LASTEXITCODE`.

## 3. Shared conformance suites (`@authward/test-utils`)

A new adapter or integration runs the shared suite instead of tests of its own. This is the whole test
file of an adapter:

```ts
import { runAdapterSuite } from '@authward/test-utils'
import { memoryAdapter } from '@authward/memory'

runAdapterSuite({
  name: 'memory',
  make: () => memoryAdapter(),
})
```

- **`runAdapterSuite`** covers reads, writes, every filter operator, sorting, `null`, transactions, and
  hostile or Unicode text. It also races parallel writes, and expects one winner.
- **`runSecondaryStorageSuite`** covers `get`, `set`, `delete`, expiry, and counting with `increment`
  when the store has it.
- **`runIntegrationSuite`** drives the framework's own server, never a hand-written event object. The
  app adds `suitePlugin()`. It covers every body type and method, sign-up, sign-in, sign-out, session
  renewal, cookie flags, several `Set-Cookie` headers, OAuth query strings, `x-forwarded-proto`, CSRF
  refusals and protected routes.

Where a framework needs a real app, it is in the package's `test/app` folder, as for SvelteKit, Astro,
SolidStart and TanStack Start. [Build an adapter](guides/community-adapter.md) shows the options for a
real database.

## 4. Testing against real databases locally

The adapter tests use PostgreSQL, MySQL, SQL Server and MongoDB when their variables are set, and skip
them when not. **Point them only at a database you can lose:** the suites create, change and delete
tables.

1. Start throwaway databases with Docker:

   ```bash
   docker run -d --name authward-pg -e POSTGRES_PASSWORD=authward-ci -e POSTGRES_DB=authward -p 5432:5432 postgres:17
   docker run -d --name authward-mysql -e MYSQL_ROOT_PASSWORD=authward-ci -e MYSQL_DATABASE=authward -p 3306:3306 mysql:8.4
   docker run -d --name authward-mssql -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD=Authward-ci-2026 -p 1433:1433 mcr.microsoft.com/mssql/server:2022-latest
   docker run -d --name authward-mongo -p 27017:27017 mongo:8 --replSet rs0 --bind_ip_all
   docker exec authward-mongo mongosh --quiet --eval "rs.initiate()"
   ```

2. Set the variables of the ones you started:

   | Variable                        | Example local value                                                             | Used by                               |
   | ------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------- |
   | `POSTGRES_URL`                  | `postgres://postgres:authward-ci@127.0.0.1:5432/authward`                       | `kysely`, `database-tests`            |
   | `MYSQL_URL`                     | `mysql://root:authward-ci@127.0.0.1:3306/authward?allowPublicKeyRetrieval=true` | `drizzle`, `kysely`, `database-tests` |
   | `MSSQL_HOST` / `MSSQL_PASSWORD` | `127.0.0.1` / `Authward-ci-2026`                                                | `kysely`, `database-tests`            |
   | `MONGODB_URL`                   | `mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true`               | `mongodb`, `database-tests`           |

   MySQL needs `allowPublicKeyRetrieval=true` because the connection has no TLS. Use it only for a
   throwaway server on your own machine, never for a real database.

3. Run the suites one at a time, because they share the MySQL database:

   ```bash
   pnpm turbo run test --concurrency=1 --filter=@authward/kysely --filter=@authward/drizzle --filter=@authward/prisma --filter=@authward/mongodb --filter=@authward/database-tests
   ```

With no variables set, the suites still run on SQLite and PGlite (PostgreSQL inside Node.js).

What is covered, and what isn't:

- `tooling/database-tests` creates the tables of every first-party plugin on each engine and uses them,
  through Kysely's migrations and through the schema the CLI writes for Drizzle. A new plugin's tables
  are covered once the plugin is in its `test/setup.ts`.
- Prisma checks the generated models for all five of its databases, but the Prisma adapter itself runs
  on PGlite and SQLite only.
- The Workers tests run the shared suites in Cloudflare's own runtime, through Miniflare.

## 5. Coverage floors, latency budgets & mutation thresholds

| Check    | Limit                                                                                                              | Set in                                |
| -------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| Coverage | 90% of lines, functions, branches and statements in `core`, `jwt`, `passkey` and `saml`; 80% in each other package | `vitest.config.ts`                    |
| Latency  | Median `get-session` under 5 ms with a cookie and 2 ms without; sign-in under 60 ms                                | `packages/core/bench/latency.test.ts` |
| Mutation | At least 75% of the changes Stryker makes must fail a test. Runs nightly, split over containers                    | `packages/core/stryker.config.json`   |

- **Coverage** needs a build first, because Angular and the shared suites are measured from their built
  files. Without the databases above, Kysely and MongoDB fall below their floor, so don't be alarmed by
  that locally. With them, add `--no-file-parallelism`, as CI does.
- **Latency** is measured with a cheap password hash, so it shows the time of Authward's own work. A
  real sign-in takes longer, because the default hash is slow on purpose.

## 6. Mocking & flake-prevention rules

1. **Use `memoryAdapter()`, not a mocked database.** It checks columns against the schema, as a real
   one would.
2. **Mock only what is outside:** the network, the clock, and email and SMS senders. Pass them in as
   options instead of patching globals.
3. **Control the clock.** For codes, expiries and rate-limit windows, pass a fixed `now`. A test that
   waits, or crosses a 30-second code window, fails now and then.
4. **Clean up** servers, timers and temporary folders in `afterEach` or `afterAll`, and listen on port
   `0`, so tests can run side by side.
5. **Test an endpoint both ways:** over HTTP for the status, headers, cookies and CSRF, and through
   `auth.api` for the return value and error code.

## Code samples

`pnpm check:samples` compiles every `ts` and `tsx` block of the docs, package READMEs and skills
against the built packages, with `strict` on. Run `pnpm build` first. A wrong
option, argument, method or import fails with the Markdown file and line. `tooling/reference/samples`
holds what a sample may use without declaring it:

- `auth` and `authClient` are typed from an instance with every first-party plugin that adds
  endpoints. So are imports of `./auth` and `./auth-client`, or an alias such as `@/lib/auth`.
- A name an earlier sample on the page declares, or an `@authward/*` export, may go without its
  import. `createAuth({ ... })` may leave out `database`.
- Other names (`db`, `showMessage`) and app files (`./db`) are the reader's own and aren't checked.
  The codes this allows, each with its reason, are at the top of `tooling/reference/sample-check.mjs`.
- A package the repository doesn't install needs a line in `samples/shims.d.ts`.

Show partial options inside a call, such as `createAuth({ session: { ... } })`, and put two files in
two blocks. Only when a sample can't compile at all, put
`<!-- sample: fragment (the reason) -->` above it. The check lists every fragment.

## Generated setups

`pnpm check:pack` also tests what a new user gets from `npx @authward/cli init`:

1. It writes every framework in Quick Start mode, and a range of databases, ORMs, hosts and email
   senders, from the packed packages. Each app has only the `@authward/*` packages in its own install
   plan, so a package missing from the plan fails.
2. It type-checks all the generated files against the real ORM and server packages.
3. Most apps then create their tables with the printed steps, and go through sign-up, the emailed link,
   sign-in, the session and sign-out. They run on SQLite, libSQL, a D1 binding backed by SQLite, and
   PostgreSQL (PGlite).

These are only type-checked, not run: MySQL, SQL Server, MongoDB and hosted Turso, and the route files
of SvelteKit, Astro, Nuxt and TanStack Start.

There is also one app per UI kit, which imports the kit, `@authward/ui-core` and its styles. The React
one adds the screens that `ui add` copies. To add a case, edit `tooling/pack-check/setup-cases.mjs`.

Before all this, `check:pack` compiles one file per export of every package, strict and with
`skipLibCheck` off. An error in an Authward declaration always fails. Third-party packages whose own
declarations have errors are listed, with the reason, in `tooling/pack-check/consumer-types.mjs`.

## Lowest supported versions

The lockfile holds the newest version of each framework, ORM and driver, so normal test runs cover
the top of each peer range. `tooling/ci/peer-floors.mjs` covers the bottom: it copies the
repository, pins every third-party peer to the first version of its range, installs, and runs the
packages' own tests. Your lockfile stays as it is. `peer-floors.yml` runs it each night with real
databases, and you can start it by hand from the Actions tab.

```bash
pnpm build
node tooling/ci/peer-floors.mjs                 # every package with peers
node tooling/ci/peer-floors.mjs drizzle nestjs  # only these
```

When a floor fails, first check whether the package or only its test setup needs the newer version.
Fix the test setup, or raise the range in `package.json` and run `pnpm reference:sync`, which
updates [the compatibility table](reference/compatibility.md). Packages that must move together
with a peer are listed in `tooling/ci/peer-companions.mjs`.

## Other runtimes

`examples/fetch-app/src/flow.ts` signs up, reads the session, signs out, tries a wrong password and
signs in again, over HTTP with the real scrypt hasher and a SQLite file. CI runs it on Bun and
Deno, and `node src/flow.ts` works too. `packages/workers/test/workerd-suites.test.ts` runs the
shared adapter, secondary-storage and integration suites inside workerd. See
[Runtimes](api/runtimes.md#what-is-tested).
