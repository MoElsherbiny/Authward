# Core API

`createAuth` from `@authward/core` turns your options into one object: a Web-standard HTTP handler, the
same endpoints as typed server functions, and the schema of your tables. This page covers that object
and what you can build on it: endpoints, hooks, plugins and adapters.

```ts
import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

export const auth = createAuth({
  secret: process.env.AUTH_SECRET, // `npx @authward/cli secret` prints one
  database: memoryAdapter(), // for trying it out: a restart loses every account
  emailAndPassword: { enabled: true },
})

export default { fetch: auth.handler } // answers /api/auth/*
```

For a real database, pick a [database adapter](adapters.md). To mount the handler on your framework, see
[Framework integrations](integrations.md) and [Full-stack frameworks](fullstack.md).

## createAuth(options)

These are the general options. Each feature adds its own, such as
[`session`](sessions.md#options) and [`emailAndPassword`](email-password.md#options). The
[options reference](../reference/options.md#authoptions) lists all of them with their defaults.

```ts
import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

export const auth = createAuth({
  secret: process.env.AUTH_SECRET, // 32+ random characters; AUTH_SECRET is read when missing
  baseURL: 'https://app.example.com', // set it in production; AUTH_URL is read when missing
  basePath: '/api/auth', // default
  trustedOrigins: ['https://admin.example.com'],
  database: memoryAdapter(),
  models: { user: { modelName: 'users' } }, // optional custom table names
  plugins: [],
  hooks: { before, after }, // your own functions; see Hooks below
  databaseHooks: { user: { create: { before, after } } },
  logger: { level: 'warn' },
  advanced: { generateId: 'random', maxBodySize: 1_048_576 },
})
```

`createAuth` validates the options at start-up and throws `AuthwardError` with code
`INVALID_OPTIONS` and a message that names the option, for example
`Invalid option "secret": use at least 32 characters.`

| Option                     | Rule                                                                                         |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| `secret`                   | 32+ characters, 8+ different characters, not a placeholder such as `changeme`                |
| `previousSecrets`          | old secrets kept for rotation; `AUTH_PREVIOUS_SECRETS` is read when missing                  |
| `baseURL`                  | an http or https URL, `{ allowed, fallback }` or a function; `AUTH_URL` is read when missing |
| `basePath`                 | starts with `/`, no trailing `/`                                                             |
| `trustedOrigins`           | origins such as `https://admin.example.com` or `https://*.example.com`, or a function        |
| `database`                 | an adapter, or a function that returns one, with every adapter method                        |
| `models`                   | only models that exist, such as `user`                                                       |
| `plugins`                  | unique ids; no two plugins add an endpoint with the same name                                |
| `logger.level`             | `debug`, `info`, `warn` or `error`                                                           |
| `logger.format`            | `pretty` or `json`                                                                           |
| `advanced.requestIdHeader` | a header name such as `x-request-id`, or `false`                                             |
| `advanced.generateId`      | `random` (default), `uuid`, `serial` or `false` (the database makes ids) or a function       |
| `advanced.maxBodySize`     | whole bytes from 1 to 10 MB (default 1 MB)                                                   |

It returns:

| Member                   | What it is                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| `auth.handler(request)`  | `(request: Request) => Promise<Response>`. Mount it on any framework.                             |
| `auth.api.<name>(input)` | The same endpoints called on the server, fully typed. Returns the data or throws `AuthwardError`. |
| `auth.$context`          | `Promise<AuthContext>`: resolved options, storage with hooks, sessions, logger, schema and keys.  |
| `auth.$Infer`            | Types only: `typeof auth.$Infer.User` and `typeof auth.$Infer.Session`, with your extra fields.   |
| `auth.options`           | The options as passed, for type inference by the client.                                          |
| `auth.schema`            | The schema description of core and plugin tables, for adapters and the CLI.                       |

## Endpoints

An endpoint is a path, a method and a function. You add your own through a plugin:

```ts
import { createEndpoint } from '@authward/core'
import { z } from 'zod'

const hello = createEndpoint(
  '/hello',
  { method: 'POST', body: z.object({ name: z.string() }) },
  async (ctx) => ({ greeting: `Hello ${ctx.body.name}` }),
)
```

- Bodies and queries are validated with any [Standard Schema](https://standardschema.dev)
  library: Zod, Valibot or ArkType. Invalid input gives `400 VALIDATION_ERROR` with the issues.
- Bodies may be JSON or URL-encoded forms, up to `advanced.maxBodySize` bytes (1 MB default).
- `ctx` holds `body`, `query`, `params`, `headers`, `request`, `path`, `method`, `context`,
  `setHeader(name, value)` and `redirect(url, status?)`. `Set-Cookie` headers add up; other
  headers replace.
- Paths can hold parameters such as `/callback/:provider`. Static paths win over parameters.
- An endpoint may return data (sent as JSON), `ctx.redirect(...)` or a `Response`.
- Every JSON answer and redirect carries `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`,
  `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Referrer-Policy: no-referrer`
  and `X-Frame-Options: DENY`. Set `Strict-Transport-Security` and CORS in your server or proxy.
- `serverOnly: true` endpoints exist on `auth.api` only, never over HTTP.

Add it with a plugin, and it can be called two ways with the same result and types:

```ts
export const auth = createAuth({ database, plugins: [{ id: 'hello', endpoints: { hello } }] })

// Over HTTP. Without the content type the answer is 415.
await fetch('/api/auth/hello', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name: 'Mo' }),
})
// On the server
await auth.api.hello({ body: { name: 'Mo' } })
```

Pass `asResponse: true` to get the `Response` from `auth.api` instead of the data, or
`returnHeaders: true` to get `{ data, headers }`. Without either, cookies the call sets are lost; see
[Reading the session on your server](integrations.md#reading-the-session-on-your-server).

## Built-in endpoints

These work whatever features you turn on:

| Name                  | Method and path               | Result                                   |
| --------------------- | ----------------------------- | ---------------------------------------- |
| `ok`                  | `GET /ok`                     | `{ ok: true }`                           |
| `ready`               | `GET /ready`                  | `{ status, checks }`, 503 when not ready |
| `getSession`          | `GET /get-session`            | `{ session, user }` or `null`            |
| `listSessions`        | `GET /list-sessions`          | the user's live sessions                 |
| `revokeSession`       | `POST /revoke-session`        | `{ success: true }`                      |
| `revokeOtherSessions` | `POST /revoke-other-sessions` | `{ success: true }`                      |
| `revokeSessions`      | `POST /revoke-sessions`       | `{ success: true }`                      |
| `signOut`             | `POST /sign-out`              | `{ success: true }`                      |
| `updateSession`       | `POST /update-session`        | `{ session }`                            |
| `updateUser`          | `POST /update-user`           | `{ user }`                               |
| `uiConfig`            | `GET /ui-config`              | what sign-in pages may show              |
| `setSessionFields`    | server only                   | `{ session }`                            |
| `purgeExpired`        | server only                   | what the clean-up removed                |
| `resealSecrets`       | server only                   | `{ columns, keyed, remaining }`          |

The session endpoints are described in [Sessions, cookies and CSRF](sessions.md). The email
and password endpoints (`signUpEmail`, `signInEmail`, `verifyEmail`, `resetPassword`,
`changePassword`, `changeEmail`, `deleteUser` and more) are in
[Email and password](email-password.md), and the provider ones in
[OAuth and social sign-in](social.md#endpoints). The [endpoints reference](../reference/endpoints.md)
lists every route, plugins included.

## Errors

One class, `AuthwardError`, with a stable `code`, an HTTP `status` and a safe `message`.
Unknown errors become `500 INTERNAL_ERROR`; the detail is logged, never sent.

| Code                     | Status |
| ------------------------ | ------ |
| `INVALID_OPTIONS`        | 500    |
| `VALIDATION_ERROR`       | 400    |
| `BAD_REQUEST`            | 400    |
| `UNAUTHORIZED`           | 401    |
| `FORBIDDEN`              | 403    |
| `INVALID_ORIGIN`         | 403    |
| `NOT_FOUND`              | 404    |
| `METHOD_NOT_ALLOWED`     | 405    |
| `CONFLICT`               | 409    |
| `PAYLOAD_TOO_LARGE`      | 413    |
| `UNSUPPORTED_MEDIA_TYPE` | 415    |
| `TOO_MANY_REQUESTS`      | 429    |
| `INTERNAL_ERROR`         | 500    |

Email and password add these codes:

| Code                        | Status |
| --------------------------- | ------ |
| `INVALID_EMAIL_OR_PASSWORD` | 401    |
| `INVALID_PASSWORD`          | 400    |
| `USER_ALREADY_EXISTS`       | 422    |
| `EMAIL_NOT_VERIFIED`        | 403    |
| `INVALID_TOKEN`             | 400    |
| `PASSWORD_TOO_WEAK`         | 400    |
| `PASSWORD_REUSED`           | 400    |
| `PASSWORD_LEAKED`           | 400    |
| `SESSION_NOT_FRESH`         | 403    |
| `PASSWORD_ALREADY_SET`      | 409    |
| `INVALID_CALLBACK_URL`      | 400    |
| `FEATURE_DISABLED`          | 404    |

The error body is `{ code, message, issues? }`. The cause is never sent. A `405` answer
carries an `Allow` header. `auth.api` throws the same error the HTTP answer describes.

Social sign-in, second sign-in steps and plugins have codes of their own. [Error
codes](../reference/errors.md) explains each one and how to fix it.

## Hooks

Hooks run your code around endpoints and database writes:

```ts
import { AuthwardError, createAuth } from '@authward/core'

export const auth = createAuth({
  database,
  hooks: {
    before: async (ctx) => {
      if (ctx.path === '/sign-up/email' && !(await signUpsOpen()))
        throw new AuthwardError('FORBIDDEN')
      return undefined // keep the input as it is
    },
  },
  databaseHooks: {
    user: { create: { after: async (user) => crm.addContact(user.id, user.email) } },
  },
})
```

- `hooks.before(ctx)` runs before every endpoint. Throw `AuthwardError` to stop the request,
  or return `{ body, query }` to replace the input.
- `hooks.after(ctx)` runs after every endpoint with `ctx.result`. Return a value to replace it.
- `databaseHooks.<model>.<create|update|delete>.before(data)` may return changed data or
  `false` to cancel. `delete.before` receives the row about to be deleted.
  `.after(record)` runs once the write is saved: after the commit, when it is part of a transaction.
- Plugin hooks have a `matcher(ctx)` and run after the options hooks, in plugin order. A plugin hook
  marked `first: true` runs before all of them.

## Plugins

```ts
import type { AuthPlugin } from '@authward/core'

const myPlugin = {
  id: 'my-plugin',
  endpoints: { hello }, // added to auth.handler and auth.api, typed
  schema: { user: { fields: { nickname: { type: 'string', required: false } } } },
  hooks: { before: [{ matcher: (ctx) => ctx.path === '/hello', handler }] },
  init: (context) => {}, // runs once, before the first request
} satisfies AuthPlugin
```

Two plugins that define the same field fail at start-up with a message naming both. See
[Build a plugin](../guides/build-a-plugin.md) for a full one.

## Data model

Core describes four models. Adapters turn the description into tables.

| Model          | Fields                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `user`         | id, name, email (unique), emailVerified, image, createdAt, updatedAt                                                                                                           |
| `session`      | id, userId, tokenHash (unique), expiresAt, ipAddress, userAgent, fixedExpiry, createdAt, updatedAt                                                                             |
| `account`      | id, userId, providerId, accountId, passwordHash, passwordHistory, accessToken, refreshToken, idToken, accessTokenExpiresAt, refreshTokenExpiresAt, scope, createdAt, updatedAt |
| `verification` | id, identifier, valueHash, expiresAt, createdAt, updatedAt                                                                                                                     |

Secret values (session tokens, verification values) are stored only as hashes. Provider tokens are
encrypted. `fixedExpiry` marks a session that is never extended.

Plugins add models and fields of their own, and `rateLimit.storage: 'database'` adds a `rateLimit`
table. Run `npx @authward/cli generate` or `migrate` after you change plugins or fields.

## Adapter interface

You need this only to support another database; see
[Build an adapter](../guides/community-adapter.md).

```ts
interface Adapter {
  id: string
  setup?(setup: AdapterSetup): void
  create(args: { model: string; data: Row }): Promise<Row>
  findOne(args: { model: string; where: Where[] }): Promise<Row | null>
  findMany(args: FindManyArgs): Promise<Row[]> // model, where?, limit?, offset?, sortBy?
  update(args: { model: string; where: Where[]; update: Row }): Promise<Row | null>
  updateMany(args: { model: string; where: Where[]; update: Row }): Promise<number>
  delete(args: { model: string; where: Where[] }): Promise<void>
  deleteMany(args: { model: string; where: Where[] }): Promise<number>
  count(args: { model: string; where?: Where[] }): Promise<number>
  increment?(args: {
    model: string
    where: Where[]
    field: string
    amount: number
    update?: Row
  }): Promise<number>
  transaction?<R>(run: (adapter: Adapter) => Promise<R>): Promise<R>
}
```

`where` is a list of `{ field, value, operator?, connector? }` with operators `eq`, `ne`,
`lt`, `lte`, `gt`, `gte`, `in`, `not_in`, `contains`, `starts_with`, `ends_with`.

## Secrets

One `secret`. Keys for each purpose (`cookie`, `token`, `encryption`) are derived with HKDF
(SHA-256) from Web Crypto, so one leaked purpose key reveals nothing about the others.

### Rotating the secret

For a planned rotation, put the new secret in `secret` and move the old one to
`previousSecrets`. New cookies, tokens and encrypted values use the new secret, and values made
with an old one keep working, so nobody is signed out. **Never list a secret that leaked**: a
retired secret is still trusted. Follow the
[emergency runbook](../security/runbooks.md#emergency-rotation-confirmed-auth_secret-leak) instead.

```ts
createAuth({
  secret: process.env.AUTH_SECRET, // the new one
  previousSecrets: [process.env.AUTH_SECRET_OLD!], // or AUTH_PREVIOUS_SECRETS="old1,old2"
})
```

Some values outlive every cookie: two-factor secrets, provider tokens, SSO and webhook secrets
and signing keys. Each moves to the new secret when it is next read. Move the rest before you
drop the old secret, or those users are locked out:

```bash
npx @authward/cli reseal
```

or from your own code, such as a one-off job on Workers:

```ts
const report = await auth.api.resealSecrets({ body: { dryRun: false } })
// { columns: [{ model, field, current, resealed, unreadable }], keyed: [...], remaining: 0 }
```

`keyed` lists hashes that can't be moved, such as backup codes and audit signatures, with what to
do about each. A plugin of your own declares its encrypted columns with `sealed`, and reads them
with `openColumn`, which moves a value when only an old secret opens it:

```ts
import { type AuthPlugin, openColumn, type SealedColumn } from '@authward/core'

const token: SealedColumn = { model: 'crmLink', field: 'token', purpose: 'crm-token' }

const crm: AuthPlugin = {
  id: 'crm',
  schema: { crmLink: { fields: { token: { type: 'string' } } } },
  sealed: [token],
}
// const plain = await openColumn(ctx.context, token, row)
```

Each previous secret follows the same rules as `secret`. Database rows never hold a
secret, and session tokens are stored only as SHA-256 hashes, so a database copy alone
cannot sign anyone in.

### Several hosts

An app that answers on more than one host picks the origin per request, from a list:

```ts
createAuth({
  baseURL: {
    allowed: ['https://app.example.com', 'https://*.example.com'],
    fallback: 'https://app.example.com', // any other host, and calls with no request
  },
  trustedOrigins: ['https://*.example.com'],
})
```

For domains customers add while the app runs, pass functions and look the host up in your own
data. Never return a host only because the request named it: emailed links are built from it.

```ts
createAuth({
  baseURL: async ({ request }) => {
    const host = request && new URL(request.url).host
    return (await domains.isVerified(host)) ? `https://${host}` : 'https://app.example.com'
  },
  trustedOrigins: async () => (await domains.verified()).map((host) => `https://${host}`),
})
```

A pattern holds one `*`, in the first label. It stands for letters, digits and hyphens, so
`https://*.example.com` matches `https://acme.example.com` but not `https://a.b.example.com` or
`https://example.com.evil.com`. Patterns need https, except under `localhost`, and are refused under
public suffixes and shared hosts such as `vercel.app`, where a stranger can get a matching name. That
list is not complete: only use a star under a domain you own.

An invalid origin from a function is skipped and logged. Other packages that need a fixed address,
such as `jwt`, take their own option (`issuer`) or use `fallback`.

### Links and the Host header

Email links are built from `baseURL`. Without it, the request origin is used only when it
is in `trustedOrigins` or is a local address such as `localhost`. Any other host gives
`BAD_REQUEST`, so a forged `Host` header can never put an attacker's site into a reset
link. Set `baseURL` in production.

## Related pages

- [Sessions, cookies and CSRF](sessions.md)
- [Plugins and rate limits](plugins.md)
- [Logs, traces, metrics and health checks](observability.md)
