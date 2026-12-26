# Troubleshooting

Common problems and their fixes. [Part 1](#part-1-app-developers) is for using Authward in an app, and
[Part 2](#part-2-contributors) is for working on this repository.

In an app, start with these two:

1. Run `npx @authward/cli doctor`. It checks your setup for security mistakes and a schema that is out
   of date.
2. Look up the error's `code` in the [error reference](reference/errors.md), which says how to fix each
   one. `/api/auth/ok` answering `{ "ok": true }` tells you the routes are mounted.

---

## Part 1: App developers

### `403 INVALID_ORIGIN` on POST/PUT/PATCH/DELETE

- **Cause:** Authward refuses a state-changing request from a site it doesn't know, to stop cross-site
  request forgery. The `Origin` header (or `Referer`, when there is no `Origin`) must match `baseURL`
  or an entry in `trustedOrigins`. A request with neither is refused when it carries cookies, unless
  the browser says it is same-origin. `Origin: null`, which sandboxed iframes send, is always refused.
- **Fix:**
  1. Set `baseURL`, or `AUTH_URL`, to your exact public URL in production, such as
     `https://app.example.com`. This matters most behind a proxy that ends HTTPS, where your server
     sees `http://`.
  2. Leave both out in development. Authward then accepts the address your dev server runs on,
     whatever the port.
  3. If your frontend runs on another origin, such as Vite on `:5173` calling an API on `:3000`, add
     it: `trustedOrigins: ['http://localhost:5173']`.
  4. Never set `advanced.disableCSRFCheck: true` in production.

### `__Host-` cookies not saved on local HTTP (`localhost`)

- **Symptom:** sign-in answers `200`, but the next request is signed out.
- **Cause:** a cookie whose name starts with `__Host-` is `Secure`, so browsers refuse it on plain
  `http://`. Some make an exception for `localhost`, and none for an address such as
  `http://192.168.1.20`. Authward sets it when `advanced.useSecureCookies` is `true`, or `baseURL`
  starts with `https:`, or, with no `baseURL`, when the request came over HTTPS.
- **Fix:** in development, leave `baseURL` and `AUTH_URL` unset, or set the `http://` address you open.
  A production `AUTH_URL` left in a local `.env` file is the usual reason. In production, serve over
  HTTPS and set `baseURL` to the `https://` address.

### "No client IP is known" in the logs

- **Cause:** Authward never blindly trusts `X-Forwarded-For`, because clients can fake it. With no
  `advanced.ipAddressHeaders`, and no public address from the framework adapter, everyone shares
  one looser limit (20 times the usual one) on sign-in and other paths with a rule of their own.
- **Fix:** Name the header your host sets. `CLIENT_IP_HEADERS` from `@authward/core` has the ones of
  Cloudflare, CloudFront, Fly, Netlify and Vercel. Behind Nginx, use `['x-real-ip']`, or
  `['x-forwarded-for']` with [`trustedProxies`](api/sessions.md#client-ip-and-user-agent) when more
  than one proxy adds to it.
- **"without a valid address":** the header is set, but a request came without it or with something
  else in it. Check the name, and that nobody can reach the server around the proxy.

### Rate limits or lockouts reset on serverless / multi-instance deployments

- **Cause:** without `secondaryStorage`, counters are kept in memory. Each server or isolate has its
  own, and a cold start empties them.
- **Fix:** set `rateLimit.storage: 'database'`, or give Authward a `secondaryStorage` that can count in
  one step (it has `increment`), such as Redis or a Durable Object. A store that can't, such as
  Cloudflare KV, makes Authward count in the database. See
  [Shared storage](guides/shared-storage.md).

### Missing table or column errors after adding a plugin

- **Cause:** plugins such as `twoFactor()`, `organization()`, `auditLog()`, `apiKey()`, `jwt()`,
  `passkey()` and `saml()` add tables or columns.
- **Fix:** update your schema whenever you add or upgrade a plugin.

  With Drizzle or Prisma, write the schema, then create and run a migration with that tool:

  ```bash
  npx @authward/cli generate
  ```

  With Kysely, this creates what is missing directly:

  ```bash
  npx @authward/cli migrate
  ```

### Cross-origin requests failing in the browser (CORS)

- **Cause:** Authward sends CORS headers only on routes that ignore cookies, such as `/jwks`,
  `/oauth2/token`, `/device/token` and the OpenID Connect provider's token and discovery routes. For
  every other route, CORS belongs to your framework or proxy.
- **First check the sites.** Default cookies travel between subdomains of one site, but never between
  two sites such as `my-app.vercel.app` and `my-api.fly.dev`, whatever CORS says. See
  [Apps on another site](api/sessions.md#apps-on-another-site).
- **Fix:** Configure your framework's CORS middleware to allow your frontend origin explicitly
  (never `*` with credentials), set `Access-Control-Allow-Credentials: true`, and add the same
  origin to Authward's `trustedOrigins`. If using `session.bearer: true` from another origin,
  also expose `set-auth-token` in `Access-Control-Expose-Headers`.

### `413 PAYLOAD_TOO_LARGE` on auth routes

- **Cause:** Requests exceeding `advanced.maxBodySize` (default 1 MB) are rejected before parsing.
- **Fix:** don't send large values, such as a base64 image, to an auth route. If you need to, raise
  `advanced.maxBodySize`, up to 10 MB. The framework adapters follow it, unless you give them a
  `maxBodySize` of their own.

### `Set baseURL so Authward can build links`

- **Cause:** Authward was about to put a link in an email or start a social sign-in, and doesn't know
  its own public address. It won't take it from the request, because a forged `Host` header would then
  send your users' reset links to another site. Only `localhost` and `trustedOrigins` are accepted.
- **Fix:** set `baseURL` or `AUTH_URL` to your public URL.

### `INVALID_OPTIONS` when the app starts

- **Cause:** an option is wrong. The message names it. The most common one is `secret`: it is missing,
  shorter than 32 characters, or looks like a placeholder.
- **Fix:** make a secret with `npx @authward/cli secret`, and put it in `AUTH_SECRET`.

### OAuth `redirect_uri_mismatch` on social sign-in

- **Symptom:** the social provider rejects the sign-in screen before returning to your app, or your
  server logs `Provider sign-in failed` with `redirect_uri_mismatch`.
- **Cause:** the callback URL registered in the provider's console does not exactly match
  `<baseURL><basePath>/callback/<providerId>` (including scheme `http`/`https`, port, trailing
  slash, or `www`). Behind a reverse proxy without `baseURL`, Authward may also compute an `http://`
  callback URL.
- **Fix:**
  1. Set `baseURL` (or `AUTH_URL`) to your exact public URL.
  2. Register `<baseURL>/api/auth/callback/<providerId>` verbatim at the provider (for example
     `https://app.example.com/api/auth/callback/github`, or
     `http://localhost:3000/api/auth/callback/github` in local development).
  3. On preview deployments with dynamic URLs, configure
     [`oauthProxy`](api/social.md#preview-deployments) so previews route callbacks through
     production.

### `ACCOUNT_NOT_LINKED` on social sign-in

- **Symptom:** a user tries to sign in with Google, GitHub or another social provider and lands on
  `?error=account_not_linked`.
- **Cause:** an account with that email address already exists (for example, created with email and
  password), and the provider is not in `accountLinking.trustedProviders` — or the provider did not
  assert that the email is verified. Authward blocks automatic linking to prevent pre-hijacking.
- **Fix:**
  1. If you trust a provider's email verification (such as Google or GitHub), add its id to
     `accountLinking: { trustedProviders: ['google', 'github'] }`.
  2. Otherwise, ask the user to sign in with their existing method first and connect the provider
     from account settings via `authClient.linkSocial(...)`. See
     [Linking accounts](api/social.md#linking-accounts).

### Revoked session still works briefly (`session.cookieCache`)

- **Symptom:** after calling `revokeSession`, `banUser`, or signing out from another device,
  `getSession` still returns the old session for up to a few minutes.
- **Cause:** `session.cookieCache.enabled` is turned on. Requests reading the cached cookie skip
  the database for up to `cookieCache.maxAge` seconds (default 300). Endpoints built on
  `requireSession` always check the database, but plain `getSession` reads do not.
- **Fix:**
  1. For sensitive reads or right after a security change, pass `?disableCookieCache=true` (or
     `query: { disableCookieCache: true }` in `auth.api.getSession`).
  2. Reduce `session.cookieCache.maxAge`, or turn `cookieCache` off and use
     [Redis](guides/shared-storage.md) or [Durable Objects](api/workers.md) as `secondaryStorage`
     for immediate revocation without hitting the primary database.

### MySQL collation mismatch (case-insensitive or accent-insensitive lookups)

- **Symptom:** duplicate emails with accents collide, case-sensitive tokens or IDs match the wrong
  row, or lookups behave differently on MySQL than PostgreSQL.
- **Cause:** MySQL's default `utf8mb4_0900_ai_ci` collation ignores letter case and accents, and
  Drizzle Kit / Prisma schema files cannot declare per-column binary collations.
- **Fix:** create the MySQL database with a binary collation before running migrations:

  ```sql
  CREATE DATABASE app CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
  ```

  See [Letter case and accents](api/adapters.md#letter-case-and-accents).

### Next.js Server Components do not extend the session

- **Symptom:** active users who browse server-rendered Next.js pages are signed out after
  `session.expiresIn` (default 7 days) instead of staying signed in.
- **Cause:** Next.js Server Components cannot set response cookies, so `getSession(auth, await headers())`
  validates the session without renewing it. If the browser never calls `authClient.useSession()`,
  the sliding refresh never writes an updated cookie.
- **Fix:** call `extendSession` from `@authward/next` in `proxy.ts` (Next.js 16) or pass
  `await cookies()` to `getSession(auth, await headers(), await cookies())` in Route Handlers and
  Server Actions. See [Next.js integration](api/integrations.md#nextjs-authwardnext).

---

## Part 2: Contributors

### `pnpm check:lines` fails (250-line rule)

- **Cause:** a source file is longer than 250 lines.
- **Fix:** split it by topic, for example into the schema, the service and the endpoints, in
  `kebab-case.ts` files next to each other. Don't squeeze it by removing blank lines or comments.

### TypeScript `isolatedDeclarations` / `exactOptionalPropertyTypes` errors

- **`isolatedDeclarations`:** Add explicit return types and parameter types on every exported
  function, arrow function, and exported `const` whose type is not trivially inferred.
- **`exactOptionalPropertyTypes`:** Distinguish `{ foo?: string }` (property may be omitted) from
  `{ foo?: string | undefined }`. Build objects conditionally (`...(val !== undefined ? { val } : {})`)
  instead of assigning `undefined` to optional properties.
- **`noUncheckedIndexedAccess`:** Guard array/record lookups (`const first = items[0]; if (!first) ...`)
  rather than using `!` (which Biome's `noNonNullAssertion` rejects).

### Biome `noNodejsModules` or `pnpm check:runtime` fails

- **Cause:** A runtime-neutral package imported `node:*` or used a Node-only global (`Buffer`,
  `process.versions`) in `src/` or emitted it into `dist/`.
- **Fix:** Replace with Web Platform APIs (`Uint8Array`, `TextEncoder`, `crypto.subtle`,
  `URL`, `fetch`). If an optional Node fast path is strictly necessary, load it dynamically via
  `globalThis.process?.getBuiltinModule?.('node:...')` with a Web-standard fallback.

### `pnpm check:reference` fails on code samples or missing descriptions

The output has a heading for each kind of problem:

- **"These public parts have no description":** add JSDoc to the export, option or endpoint. Describe an
  event in `tooling/reference/events.json`, and an error code in `docs/reference/errors.md`.
- **"The reference is out of date":** run `pnpm reference:sync` and commit the result.
- **"These code samples do not match the packages":** an `import { ... } from '@authward/...'` or an
  `auth.api` call in a Markdown file uses a name that doesn't exist. To name an endpoint in a sentence,
  leave out the `(`.
- **"docs/security/asvs.md cites evidence that does not exist":** you renamed or removed something the
  security checklist points to. Update its row, and check that it is still true.

### `pnpm check:links` fails

- **Cause:** a Markdown link points to a file or a heading that isn't there, often because a heading was
  renamed. Each line names the file, the line and the link.
- **Fix:** correct the link. For a heading, the anchor is its text in lower case with dashes for spaces
  and without punctuation.

### `pnpm check:samples` fails

- **Cause:** A `ts` or `tsx` sample in the docs, a README or a skill doesn't compile against the
  built packages. Each line names the Markdown file, the line and the TypeScript error.
- **Fix:** Correct the sample, not the generated copy in `packages/*/skill/**`. Run `pnpm build`
  first when the package itself changed. See [Code samples](TESTING.md#code-samples) for what a
  sample may leave out.

### `pnpm check:skills` or `pnpm check:jsr` fails

- **Cause:** A package `README.md`, `docs/api/*.md`, `package.json`, or `tooling/skills/packages.mjs`
  changed without regenerating synced outputs.
- **Fix:** Run `pnpm skills:sync` and/or `pnpm jsr:sync` and commit the updated generated files.
  Never hand-edit `packages/*/skill/**` or `packages/*/jsr.json`.

### `pnpm check:size` or `pnpm check:pack` fails

- **Size:** a browser entry grew past its budget in `tooling/size-check/budgets.json`. Look for a new
  import first. Raise the budget only with a reason in the pull request.
- **Pack:** each line names the package and what is wrong with it once installed. "missing" or "not
  built" usually means `pnpm build` wasn't run since your last change.

### `pnpm knip` reports unused files, exports, or dependencies

- **Cause:** An exported symbol is unused outside its own package, a file is unreachable from
  `exports`, or a dependency in `package.json` is not imported.
- **Fix:** remove it. If it is meant for users, export it from the package's entry point.

### Windows tips (PowerShell 5.1 & symlinks)

- **Command chaining:** Windows PowerShell 5.1 does not support `&&`. Separate commands with `;`
  and inspect `$LASTEXITCODE` (or run commands one per line).
- **Symlink `EPERM` errors:** On Windows without Developer Mode enabled, directory symlinks
  require `'junction'` type or elevated privileges. Tests and tooling should use `'junction'` for
  directory symlinks on `process.platform === 'win32'`.
- **Line endings:** `.gitattributes` enforces LF (`eol=lf`) across source files and shell scripts
  so `pnpm check:pack` never fails on CRLF CLI shebangs (`#!/usr/bin/env node\r\n`).
