# Instructions for AI coding agents

This file is the authoritative engineering manual for AI coding agents working in the Authward
monorepo. Follow every invariant below alongside [CONTRIBUTING.md](CONTRIBUTING.md),
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/TESTING.md](docs/TESTING.md), and
[docs/DEVELOPER_GUIDE.md](docs/DEVELOPER_GUIDE.md).

## 1. Hard engineering invariants

These rules are enforced by CI and repo tooling. Never bypass, weaken, or silence them.

1. **Web-standards boundary (runtime-neutral packages):**
   - Runtime-neutral packages (`core`, `client`, `plugins`, `jwt`, `passkey`, `dashboard`,
     `ui-core`, all `*-ui`, `angular`, `expo`, `workers`, `memory`, `drizzle`, `kysely`,
     `email-templates`, `migrate`, `devtools`, `stripe`, `test-utils`, `hono`, `elysia`,
     `next`, `sveltekit`, `astro`, `nuxt`, `react-router`, `tanstack-start`, `solid-start`,
     `qwik`) MUST NOT statically import `node:*` modules or depend on Node-only globals
     (`Buffer`, `process.env` without safe guards).
   - Enforced by `pnpm check:runtime` (`tooling/runtime-check`) and Biome's `noNodejsModules`
     rule. Optional Node fast paths inside neutral packages (such as `native-scrypt.ts` or OS
     DNS lookup) MUST load built-ins dynamically via `globalThis.process?.getBuiltinModule?.(...)`
     with a pure Web-standard fallback.
   - Node-only packages (`node`, `fastify`, `koa`, `nestjs`, `adonisjs`, `prisma`, `mongodb`,
     `saml`, `cli`) and explicit Node entry points (such as `packages/desktop/src/electron.ts`)
     are the only places allowed to import `node:*`.
2. **250-line file rule:**
   - Every tracked source file (`.ts`, `.tsx`, `.js`, `.mjs`, `.vue`, `.svelte`, etc.) MUST be
     **250 lines or fewer** (`pnpm check:lines`). Split by cohesive domain concern, never by
     arbitrary line slicing.
3. **Strict TypeScript & Biome discipline:**
   - All packages compile under `isolatedDeclarations: true`, `exactOptionalPropertyTypes: true`,
     `noUncheckedIndexedAccess: true`, and `strict: true`.
   - Write **explicit return types** and parameter types on every exported function, constant,
     and class member.
   - No `any` (`noExplicitAny`), no `!` non-null assertions (`noNonNullAssertion`), no `console.*`
     in library `src/` (`noConsole`), always use `import type` for type-only imports
     (`useImportType`), and keep functions under Biome's cognitive complexity limit.
   - File names are `kebab-case`. Never deep-import into another package's `src/` or `dist/`.
   - Add JSDoc to every exported function, type, option, endpoint, and event — `pnpm check:reference`
     fails when public APIs lack descriptions.
4. **Zero secrets or PII in logs, errors, telemetry, or git:**
   - Never log or embed passwords, tokens, session hashes, cookies, API keys, client secrets,
     or raw emails in error messages or logs. All logging flows through the redacting logger
     (`packages/core/src/logger/redact.ts`).
   - Error responses return only `{ code, message, issues? }`. Never expose stack traces,
     database errors, or whether an email/user/tenant exists.
   - Never commit `.env`, `.pem`, `.key`, `.npmrc`, or live credentials (checked by gitleaks).
5. **TDD Red-Green-Refactor:**
   - For every bug fix, security fix, or feature: write a failing test first (Red), implement
     the minimal clean change to pass (Green), then refactor while keeping tests green.
6. **`AuthwardError` taxonomy:**
   - Throw `AuthwardError` with a stable error code (never raw `Error` or `TypeError` for
     expected failures). Unexpected errors convert to `500 INTERNAL_ERROR`.
   - `AuthwardError` carries the cross-realm `Symbol.for('authward.error')` brand checked by
     `isAuthwardError()`.
   - Plugins that introduce custom error codes MUST declare them in `$ERROR_CODES` and document
     every code in `docs/reference/errors.md`.
7. **Security-first defaults:**
   - Fail closed on invalid options (`INVALID_OPTIONS`), invalid origins (`INVALID_ORIGIN`),
     missing permissions, malformed URLs, and expired/replayed tokens.
   - Use atomic conditional updates (`store.updateMany` / `WHERE` CAS) for single-use tokens,
     passkey counters, attempt budgets, and webhook delivery claims.
   - Validate all outbound server-fetched URLs (webhooks, OIDC discovery/auth, SAML) with
     `isPublicHttpsUrl` to prevent SSRF.
   - Enforce `maxBodySize` on HTTP adapters, keep CSP `frame-ancestors 'none'` on HTML/error
     responses, and always document the scoped CLI as `npx @authward/cli` (never the unscoped `authward`
     package name, which is a typosquatting hazard).
8. **Zero dead code (`pnpm knip`):**
   - Keep only what packages actually use. `pnpm knip` must report zero unused files, exports,
     or dependencies.

## 2. Layered architecture map (44 packages)

All packages live under `packages/<name>` as `@authward/<name>`:

| Layer                        | Packages                                                                                                                                                        | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Core engine**              | `core`                                                                                                                                                          | Web-standard `createAuth`, router, unified HTTP + `auth.api` pipeline, HKDF keyring, sessions/cookies/CSRF, email/password, social OAuth, rate limiting, account lockout, sign-in gate, events, telemetry, plugin & adapter contracts                                                                                                                                                                                              |
| **Storage adapters**         | `memory`, `drizzle`, `kysely`, `prisma`, `mongodb`, `workers`                                                                                                   | Implement the `Adapter` and `SecondaryStorage` contracts (including Cloudflare D1, KV, and Durable Objects in `workers`)                                                                                                                                                                                                                                                                                                           |
| **Plugins & enterprise**     | `plugins`, `passkey`, `jwt`, `saml`, `dashboard`, `email-templates`, `migrate`, `devtools`, `stripe`                                                            | First-party plugins built on the public `AuthPlugin` API: 2FA, trusted devices, risk checks, audit log, privacy, passwordless, organizations/RBAC, admin, API keys, multi-session, OTT, device auth, enterprise SSO, SCIM, SSO setup portal, webhooks; WebAuthn passkeys; JWT/JWKS/OIDC provider/M2M/resource guard; SAML 2.0; zero-JS admin dashboard; EN/AR email templates & senders; user migration; dev panel; Stripe billing |
| **Client, mobile & desktop** | `client`, `angular`, `expo`, `desktop`                                                                                                                          | Type-inferred fetch proxy (`@authward/client` with React, Vue, Svelte, Solid bindings), Angular signals/guards/interceptor, Expo SecureStore/biometrics/passkeys, Electron & Tauri system-browser/OS-keychain auth                                                                                                                                                                                                                 |
| **Framework integrations**   | `next`, `node`, `fastify`, `nestjs`, `hono`, `koa`, `elysia`, `adonisjs`, `sveltekit`, `astro`, `nuxt`, `react-router`, `tanstack-start`, `solid-start`, `qwik` | Thin adapters bridging each framework's request/response/middleware/cookies onto `auth.handler` and `auth.api`                                                                                                                                                                                                                                                                                                                     |
| **UI libraries**             | `ui-core`, `react-ui`, `vue-ui`, `solid-ui`, `svelte-ui`, `angular-ui`, `native-ui`                                                                             | Headless flow state machines, theme sanitization, i18n (en, ar RTL, de, es, fr, pt), and CSS tokens in `ui-core`; 6 framework renderers verified for markup and WCAG 2.2 AA accessibility parity                                                                                                                                                                                                                                   |
| **CLI & test tooling**       | `cli`, `test-utils`                                                                                                                                             | `@authward/cli` (`init`, `upgrade`, `generate`, `migrate`, `secret`, `reseal`, `doctor`, `ui`, `skills`, `mcp`); `@authward/test-utils` helpers for testing an app, and the conformance suites (`runAdapterSuite`, `runSecondaryStorageSuite`, `runIntegrationSuite`)                                                                                                                                                              |

Repository automation lives in `tooling/` (`line-check`, `runtime-check`, `size-check`,
`pack-check`, `link-check`, `reference`, `skills`, `jsr`, `gallery`, `tsconfig`, plus `ci/` helpers).

## 3. Golden commands

Run targeted checks while iterating, then run the full `pnpm check` gate before finishing.

```bash
# Full repository gate (every check):
pnpm check
# Runs: lint -> check:lines -> check:skills -> check:jsr -> check:reference -> check:links ->
#       knip -> typecheck -> test -> build -> check:samples -> check:runtime -> check:size -> check:pack

# Fast targeted iteration:
pnpm --filter @authward/core test
pnpm --filter @authward/core exec vitest run test/attacks/tokens.test.ts
pnpm --filter @authward/core typecheck
pnpm --filter @authward/core build

# Individual quality & compliance gates:
pnpm lint                                     # Biome lint & format check
pnpm lint:fix                                 # Auto-fix Biome formatting/lint
pnpm check:lines                              # Enforce <= 250 lines on all source files
pnpm check:links                              # Every Markdown link and heading anchor resolves
pnpm knip                                     # Unused files, exports, dependencies
pnpm test:coverage                            # Coverage floors (90% core/jwt/passkey/saml, 80% rest)
pnpm --filter @authward/core bench          # Median latency budgets
pnpm --filter @authward/core test:mutation  # Stryker mutation testing
pnpm --dir examples/e2e test:e2e              # Playwright HTTP E2E across example apps
pnpm --dir examples/e2e test:browser          # Chromium, Firefox, WebKit browser E2E

# Generated artifact sync & verification:
pnpm reference:sync && pnpm check:reference   # Sync docs/reference/* and validate doc code samples
pnpm skills:sync && pnpm check:skills         # Compile packages/*/skill/** from READMEs + docs/api
pnpm jsr:sync && pnpm check:jsr               # Sync packages/*/jsr.json for neutral packages
pnpm check:runtime                            # Verify neutral dist bundles have zero Node APIs
pnpm check:size                               # Verify browser entries stay within gzip budgets
pnpm check:pack                               # Pack every publishable tarball and import every entry
```

> **Windows PowerShell 5.1 note:** Do not chain commands with `&&` in PowerShell 5.1; use `;`
> and check `$LASTEXITCODE` (or run commands sequentially).

## 4. Testing & TDD rules

Full details live in [docs/TESTING.md](docs/TESTING.md). Key rules for agents:

- **Test placement:** Co-located unit tests live at `packages/<pkg>/src/**/*.test.{ts,tsx}`.
  Integration, security abuse, concurrency, parity, and fuzz tests live at
  `packages/<pkg>/test/**/*.test.{ts,tsx}` (fixtures in `test/fixtures/`).
- **Use `memoryAdapter`, never DB mocks:** Test business logic against `@authward/memory`
  (which enforces column validation against registered schema). Mock only true external
  boundaries (network `fetch`, clock `now`, SMS/email senders).
- **Conformance suites:**
  - Every database adapter MUST pass `runAdapterSuite` from `@authward/test-utils`.
  - Every secondary storage driver MUST pass `runSecondaryStorageSuite`.
  - Every HTTP framework integration MUST pass `runIntegrationSuite`.
- **UI accessibility & parity:** UI changes MUST pass `axe-core` WCAG 2.2 AA tests and
  cross-framework DOM parity tests against `@authward/react-ui`.
- **Property-based fuzzing:** Security parsers (cookies, PHC password hashes, IP/SSRF, CBOR,
  SCIM filters, CSV escaping) are fuzzed with `fast-check`.
- **Coverage floors:** 90% lines/functions/branches/statements for `core`, `jwt`, `passkey`,
  and `saml`; 80% across all other packages.

## 5. Documentation, reference & skills coupling

Documentation is programmatically verified during `pnpm check`:

1. **Sample validation (`pnpm check:reference`):**
   `tooling/reference/samples.mjs` scans `README.md`, every `docs/**/*.md`, and every
   `packages/**/*.md` (excluding `CHANGELOG.md`). Every fenced `import { ... } from '@authward/...'`
   MUST reference a real entry point and exported symbol, and every `auth.api.<name>(` anywhere
   in Markdown MUST match a real endpoint key (or a `createEndpoint` defined in the same file).
2. **Never hand-edit generated files:**
   - `docs/reference/{api,options,endpoints,events,error-index,compatibility}.md` and `reference.json` are
     generated from JSDoc/source by `pnpm reference:sync`. Only `docs/reference/errors.md` is
     hand-authored.
   - `packages/<pkg>/skill/**` is compiled from `packages/<pkg>/README.md` + `docs/api/*.md`
     by `pnpm skills:sync`. Never edit `skill/` directly, and never delete or rename existing
     `docs/api/*.md` files referenced by `tooling/skills/packages.mjs`.
   - `packages/<pkg>/jsr.json` is generated by `pnpm jsr:sync`.
3. **Package READMEs use absolute HTTPS links only:**
   `packages/*/README.md` files render on npmjs.com, JSR, and inside copied skills. Never use
   relative `../../` links inside any package README — use `https://authward.buildwithsherbo.com/docs/...`
   or `https://github.com/MoElsherbiny/Authward/blob/main/...`.
4. **Follow the documentation style:** [docs/community/writing-docs.md](docs/community/writing-docs.md)
   says which kind of page goes where, how it is structured and how it is worded.
5. **Keep docs in sync with code:** Whenever a public API, option, endpoint, event, error code,
   or CLI command changes, update the relevant `docs/api/*.md`, `docs/reference/errors.md`,
   and package `README.md`, then run `pnpm reference:sync` and `pnpm skills:sync`.

## 6. Git, commits, changesets & release safety

- **Conventional Commits:** `feat(core): ...`, `fix(plugins): ...`, `docs(adr): ...`,
  `chore(ci): ...`, `test(drizzle): ...`.
- **Changesets:** Add a changeset (`pnpm changeset`) for every user-facing package change.
  All publishable `@authward/*` packages share one fixed version group.
- **Release safety:**
  - **Never** run `npm publish`, `pnpm publish`, or `jsr publish` manually. Releases run only
    from `.github/workflows/release.yml` via npm OIDC trusted publishing with maintainer approval.
  - **Never** change package visibility or `"private"` fields outside a reviewed release PR
    (see [RELEASING.md](RELEASING.md)).
  - **Never** commit secrets or weaken security checks (`disableCSRFCheck`, `gitleaks` allowlists,
    `minimumReleaseAge`, or coverage thresholds) to make a test pass.
