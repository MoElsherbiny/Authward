# Architecture

This page explains how the code fits together: which package depends on which, how a request travels
through it, and where the security rules live. Read it before you change more than one package. To
use Authward in an app, start with [Getting started](getting-started.md) instead.

Authward follows a hexagonal ("ports and adapters") design. One engine, `@authward/core`, holds the
rules and speaks only Web standards: `Request`, `Response`, `Headers`, `URL` and `crypto.subtle`.
Databases, web frameworks and screens plug into it through small interfaces.

## 1. Layered package architecture (44 packages)

```mermaid
flowchart TD
  subgraph Apps["App & Edge Runtimes"]
    Runtimes["Node.js / Bun / Deno / Cloudflare Workers / Browsers / Mobile / Desktop"]
  end

  subgraph UI["UI Layer (Headless + 6 Renderers)"]
    UICore["@authward/ui-core"]
    WebUI["react-ui / vue-ui / solid-ui / svelte-ui / angular-ui"]
    NativeUI["@authward/native-ui"]
    WebUI --> UICore
    NativeUI --> UICore
  end

  subgraph Clients["Clients & Platform SDKs"]
    Client["@authward/client (core, react, vue, svelte, solid)"]
    Angular["@authward/angular"]
    Expo["@authward/expo"]
    Desktop["@authward/desktop"]
    Angular --> Client
    Expo --> Client
    Desktop --> Client
    Desktop --> Expo
  end

  subgraph Frameworks["HTTP & Full-Stack Framework Adapters (15 packages)"]
    ServerFW["next / node / fastify / nestjs / hono / koa / elysia / adonisjs"]
    FullStackFW["sveltekit / astro / nuxt / react-router / tanstack-start / solid-start / qwik"]
  end

  subgraph Plugins["First-Party Plugins & Add-ons"]
    PluginsPkg["@authward/plugins"]
    Passkey["@authward/passkey"]
    Jwt["@authward/jwt"]
    Saml["@authward/saml"]
    Dashboard["@authward/dashboard"]
    Mail["@authward/email-templates"]
    Migrate["@authward/migrate"]
    Devtools["@authward/devtools"]
    Stripe["@authward/stripe"]
    Saml --> PluginsPkg
  end

  subgraph Core["Hexagonal Core"]
    CorePkg["@authward/core"]
  end

  subgraph Storage["Storage Ports & Adapters"]
    Adapters["memory / drizzle / kysely / prisma / mongodb / workers (D1, KV, DO)"]
  end

  subgraph Tooling["CLI & Test Helpers"]
    CLI["@authward/cli"]
    TestUtils["@authward/test-utils"]
  end

  UI --> Clients
  Clients --> CorePkg
  Frameworks --> CorePkg
  Plugins --> CorePkg
  Adapters --> CorePkg
  CLI --> CorePkg
  TestUtils --> CorePkg
```

### Dependency boundaries

- **Dependencies point inward.** Adapters, integrations, plugins and clients depend on
  `@authward/core`. Core never depends on a framework, a database driver, a UI library or a plugin.
- **Neutral packages stay neutral.** A package built with `platform: 'neutral'` can't import `node:*`
  or use a Node-only global. `pnpm check:runtime` checks the build, and Biome's `noNodejsModules` rule
  checks the source.
- **Node features are optional extras.** Core uses the runtime's own `scrypt`
  (`packages/core/src/crypto/native-scrypt.ts`) and DNS lookup
  (`packages/core/src/oauth/public-address.ts`) when they exist. It finds them at run time through
  `globalThis.process?.getBuiltinModule?.(...)`, and falls back to Web standards.
- **No deep imports.** One package reaches another only through the `exports` of its `package.json`.

## 2. Unified HTTP & `auth.api` pipeline

An HTTP request (`auth.handler`) and a call from your server (`auth.api`) run the same function,
`runEndpoint` in `packages/core/src/http/pipeline.ts`. So a hook, a validation rule or an error can't
behave differently between them. [ADR 0008](adr/0008-one-pipeline-for-http-and-api.md) has the
reasoning.

```mermaid
flowchart LR
  HTTP["HTTP Request -> auth.handler(request)"] --> Strip["Strip basePath"]
  Strip --> Route["Match the route (404 / 405)"]
  Route --> Rate["Rate limit by client IP and route path"]
  Rate --> Body["Parse JSON/form body (maxBodySize)"]
  Body --> Pipeline

  API["Server Call -> auth.api.<endpoint>(input)"] --> Pipeline

  subgraph Pipeline["Shared runEndpoint Pipeline"]
    direction LR
    CSRF["CSRF Origin check"] --> Before["Options & plugin before hooks"]
    Before --> Validate["Standard Schema validation (body/query)"]
    Validate --> Handler["Endpoint handler"]
    Handler --> After["Options & plugin after hooks"]
  end

  Pipeline --> Response["HTTP: toResponse + security headers + x-request-id"]
  Pipeline --> Result["auth.api: typed data or Response (asResponse: true)"]
```

### Key pipeline properties

- **One path per route.** A path with a repeated or trailing slash gets `404`. A fixed segment wins
  over a parameter (`/:param`), and broken percent-encoding gets `400 BAD_REQUEST`.
- **Limits count the route, not the URL.** The rate limiter gets the matched `endpoint.path`, so
  writing a URL differently can't dodge a limit. `auth.api` calls are limited only when they pass
  `rateLimit: true`.
- **The origin check needs a browser request.** An `auth.api` call that passes no `request` and no
  `Origin` header isn't checked, because a browser can't have forged it.
- **Server-only endpoints have no route.** Endpoints with `serverOnly: true`, such as
  `getAccessToken`, `signJwt`, `verifyApiKey` and `purgeExpired`, answer `404` over HTTP and are left
  out of the types of `@authward/client`.
- **One error boundary.** Both paths record telemetry, log each `403` and `5xx` through the redacting
  logger, and turn an unknown exception into `500 INTERNAL_ERROR`.
- **Security headers by default.** `toResponse` adds these unless the endpoint set its own, as
  `/jwks` does for `Cache-Control`:
  - `Cache-Control: no-store`
  - `X-Content-Type-Options: nosniff`
  - `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`
  - `Referrer-Policy: no-referrer`
  - `X-Frame-Options: DENY`

## 3. Cryptography, HKDF key hierarchy & secret rotation

An app has one master `secret` of at least 32 random characters. Authward never uses it directly. For
each purpose it derives a separate key with HKDF-SHA-256 (`packages/core/src/crypto/keyring.ts`), with
the salt `authward/v1` and the label `authward:<purpose>`. A leaked key for one purpose says nothing
about the others.

```mermaid
flowchart TD
  Master["AUTH_SECRET (+ previousSecrets[])"] --> HKDF["HKDF-SHA-256 (salt: authward/v1)"]
  HKDF --> Cookie["cookie -> HMAC-SHA-256 (signed session cookie)"]
  HKDF --> CookieCache["cookie-cache -> HMAC-SHA-256 (signed session_data cookie)"]
  HKDF --> Hash["one per use -> HMAC-SHA-256 (one-time codes, backup codes, audit chain)"]
  HKDF --> Enc["one per use -> AES-256-GCM (OAuth state and tokens, TOTP seeds, JWKS private keys, webhook secrets)"]
```

### Storage & rotation guarantees

A copy of the database alone doesn't let anyone sign in:

| Value                                                          | Stored as                                                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Password                                                       | `scrypt` hash (`N=2^14, r=8, p=5`, 16-byte salt), redone at sign-in when the cost rises        |
| Session token (256 random bits)                                | SHA-256 hash. The token itself is only in the signed `HttpOnly` cookie                         |
| One-time code, backup code, device user code                   | HMAC-SHA-256 with a derived key, so a leaked row can't be guessed offline                      |
| Provider tokens, TOTP seeds, SSO and webhook secrets, JWT keys | Encrypted with AES-256-GCM and a fresh 96-bit random IV (`packages/core/src/crypto/sealed.ts`) |

**Rotating the secret signs nobody out.** Put the new value in `secret` and the old one in
`previousSecrets`. New signatures and encrypted values use the new secret, while old ones still open.
Encrypted values that nobody reads stay on the old secret until `npx @authward/cli reseal` (or
`auth.api.resealSecrets`) moves them. A plugin names its encrypted columns in `sealed` and its keyed
hashes in `keyed`, so the command knows about them.

Once the old secret is gone, everything made with it stops working. The
[rotation runbook](security/runbooks.md#planned-rotation-zero-downtime) has the steps.

## 4. Storage ports (`Adapter`, `DataStore`, `SecondaryStorage`)

- **`Adapter`** (`packages/core/src/storage/adapter.ts`) is what a database driver implements:
  `create`, `findOne`, `findMany`, `update`, `updateMany`, `delete`, `deleteMany` and `count`, plus
  the optional `setup`, `increment` and `transaction`. Every adapter passes `runAdapterSuite`.
- **`DataStore`** (`packages/core/src/storage/data-store.ts`) is what endpoints use. It maps field
  names, fills ids and timestamps, and runs your `databaseHooks`. Inside a transaction, `after` hooks
  wait for the commit.
- **`SecondaryStorage`** (`packages/core/src/storage/secondary-storage.ts`) is a key-value store such
  as Redis, Cloudflare KV or a Durable Object. It has `get`, `set` and `delete`, and an optional
  atomic `increment`. Rate limits and lockouts are kept there only when `increment` exists. Every
  driver passes `runSecondaryStorageSuite`.

**Races have one winner.** Single-use tokens, passkey counters, attempt budgets and webhook deliveries
are claimed with one conditional write (`updateMany` or `deleteMany` with a `where`), and the caller
checks how many rows changed. Never read a row, decide, and then write it.

## 5. Plugin lifecycle & the Sign-In Gate

Every feature outside sessions, email and password, and social sign-in is a plugin built on the public
`AuthPlugin` type (`packages/core/src/plugins/types.ts`). To write one, follow
[Build a plugin](guides/build-a-plugin.md).

1. **`createAuth` checks the setup.** Duplicate plugin ids, two endpoints on one route and clashing
   schema fields fail at once with `INVALID_OPTIONS`. A plugin can add checks of its own in
   `validate`.
2. **`init` runs once, before the first request.** If one fails, the next request tries again, and
   plugins that finished aren't run twice.
3. **Listeners keep no state.** An event listener gets `(event, context)`, so one plugin works with
   several `createAuth` instances.

### The sign-in gate

Every way to sign in ends in `completeSignIn` (`packages/core/src/sign-in/gate.ts`), once the first
factor is accepted. There, each plugin with a `signIn` part has its say:

1. `inspect` adds facts to the attempt, such as "this device is trusted".
2. `assess` answers `allow`, `challenge` or `block`. The strictest answer wins.
3. For a challenge, `challengeMethods` lists what the user can pass it with, and `onChallenge` sends
   a code. If no plugin offers a method, the sign-in is blocked.
4. Once the session starts, `onSuccess` runs, for example to remember the device.

After a second factor, `finishChallenge` asks `assess` again, so a user banned in the meantime is
still refused.

## 6. Headless UI (`ui-core`) & 6-framework parity

```mermaid
flowchart LR
  CoreUI["@authward/ui-core\n(Headless state machines, translations, RTL,\nsafeLinkHref, theme sanitization, CSS tokens, Tailwind theme)"]
  CoreUI --> React["@authward/react-ui\n(Reference markup + gallery snapshots)"]
  CoreUI --> Vue["@authward/vue-ui"]
  CoreUI --> Solid["@authward/solid-ui"]
  CoreUI --> Svelte["@authward/svelte-ui"]
  CoreUI --> Angular["@authward/angular-ui"]
  CoreUI --> Native["@authward/native-ui\n(React Native & Expo)"]
```

- **State and security rules live once, in `@authward/ui-core`.** That covers the steps of each
  screen, password strength, safe redirects and links (`safeRedirect`, `safeLinkHref`), style tokens
  and translations, including right-to-left Arabic.
- **The other packages only draw.** Parity tests check that Vue, Solid, Svelte and Angular render the
  same markup and ARIA attributes as React. `axe-core` checks the screens for accessibility problems
  it can detect.
- **An app can own the code.** `npx @authward/cli ui add <screen>` copies the React screens into a
  project, and refuses to write outside it.

## 7. Architecture Decision Records (ADRs)

An ADR says why something is the way it is, and what it costs. The
[full list](adr/README.md) has them all. These shape most of the code:

- [0002](adr/0002-web-standards-only.md) Web standards only in core
- [0003](adr/0003-esm-only.md) ES modules only
- [0004](adr/0004-plugin-model.md) Features are plugins
- [0005](adr/0005-adapter-model.md) One small database adapter
- [0008](adr/0008-one-pipeline-for-http-and-api.md) One pipeline for HTTP and `auth.api`
- [0009](adr/0009-sessions-cookies-and-csrf.md) Sessions, cookies and CSRF
- [0012](adr/0012-sign-in-gate-and-risk-scoring.md) The sign-in gate and risk scoring
- [0015](adr/0015-headless-ui-and-framework-parity.md) Headless UI and framework parity

## Related pages

- [Developer guide](DEVELOPER_GUIDE.md): the tools, and checklists for adding a package or endpoint
- [Testing](TESTING.md): the kinds of tests and how to run them
- [Threat model](security/threat-model.md): what each flow defends against
