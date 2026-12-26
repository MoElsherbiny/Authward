# Cloudflare Workers

`@authward/workers` runs Authward on Cloudflare Workers with Cloudflare's own storage:
a D1 database for users and accounts, KV or a Durable Object for sessions, and a Durable
Object for rate limits that hold across every location. Crypto uses Web Crypto, so the core
runs as it is. For a new project, `npx @authward/cli init --framework cloudflare` writes a similar setup
for you. It keeps sessions and rate limits in the database instead of a Durable Object.

```sh
npm install @authward/core @authward/workers @authward/kysely kysely hono @authward/hono
```

## Set up

```ts
// src/index.ts
import { createAuth } from '@authward/core'
import { authHandler } from '@authward/hono'
import {
  CLOUDFLARE_IP_HEADERS,
  d1Adapter,
  durableObjectRateLimit,
  durableObjectStorage,
  workersAuth,
} from '@authward/workers'
import { Hono } from 'hono'

export { AuthwardStore } from '@authward/workers'

const getAuth = workersAuth((env: Env) =>
  createAuth({
    secret: env.AUTH_SECRET,
    baseURL: env.AUTH_URL,
    database: d1Adapter(env.DB),
    secondaryStorage: durableObjectStorage(env.AUTH_STORE),
    rateLimit: { store: durableObjectRateLimit(env.AUTH_STORE) },
    advanced: { ipAddressHeaders: CLOUDFLARE_IP_HEADERS },
    emailAndPassword: { enabled: true },
  }),
)

const app = new Hono<{ Bindings: Env }>()
app.all('/api/auth/*', (c) => getAuth(c.env).handler(c.req.raw))

export default app
```

```jsonc
// wrangler.jsonc
{
  "name": "my-app",
  "main": "src/index.ts",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["nodejs_compat"], // native password hashing
  "d1_databases": [{ "binding": "DB", "database_name": "auth", "database_id": "…" }],
  "durable_objects": { "bindings": [{ "name": "AUTH_STORE", "class_name": "AuthwardStore" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["AuthwardStore"] }]
}
```

`Env` is the type of your bindings, which `npx wrangler types` writes from this file.

Set two variables. Locally, put them in `.dev.vars`, kept out of git:

```sh
AUTH_SECRET=... # from npx @authward/cli secret
AUTH_URL=http://localhost:8787
```

For the live Worker, run `npx wrangler secret put AUTH_SECRET`, and set `AUTH_URL` to your public https
address.

A password hash takes more CPU time than the 10 ms a request gets on the Workers free plan, so password
sign-in needs a paid plan. See [Password hashing](email-password.md#password-hashing).

Bindings arrive with each request, so `workersAuth` builds Authward once per `env` and
reuses it while the isolate lives.

## Create the tables

D1 is reached only from inside a Worker, so write the SQL and apply it with Wrangler. Export
the options you pass to `createAuth` as `authOptions` (without `database`) so the CLI can read
your plugins and fields:

```sh
npx @authward/cli generate --adapter sql --provider sqlite --output migrations/0001_auth.sql
npx wrangler d1 migrations apply auth --local
```

That changes the database `wrangler dev` uses. For the live one, run the same `apply` with `--remote`.

When you add a plugin or upgrade Authward, write only what changed as the next migration:

```sh
npx @authward/cli generate --adapter sql --provider sqlite --diff --output migrations/0002_auth.sql
```

The first command also writes `migrations/authward-schema.json`, which records what your SQL
files create. Commit it with them. In CI, `generate --adapter sql --provider sqlite --check
--output migrations/any.sql` fails when a change has no migration yet.

You can also migrate from inside a Worker, for example in a route only you can call:

```ts
import { toTables } from '@authward/core'
import { getMigrations } from '@authward/kysely'
import { D1Dialect } from '@authward/workers'
import { Kysely } from 'kysely'

const auth = getAuth(env)
const db = new Kysely({ dialect: new D1Dialect(env.DB) })
const plan = await getMigrations(db, { type: 'sqlite', tables: toTables(auth.schema) })
await plan.run()
```

## What each piece does

| Export                                   | What it does                                                               |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| `d1Adapter(env.DB)`                      | The database adapter for D1. Every value is a bound parameter.             |
| `D1Dialect`                              | A Kysely dialect for D1, if you use Kysely yourself.                       |
| `kvStorage(env.KV, { prefix })`          | Secondary storage in Workers KV, for sessions.                             |
| `durableObjectStorage(env.AUTH_STORE)`   | Secondary storage in Durable Objects. Changes are seen at once everywhere. |
| `durableObjectRateLimit(env.AUTH_STORE)` | Rate-limit counters in Durable Objects, one atomic step per request.       |
| `AuthwardStore`                          | The Durable Object class behind both. Export it from your Worker.          |
| `workersAuth(create)`                    | Builds Authward once per `env`.                                            |
| `CLOUDFLARE_IP_HEADERS`                  | `['cf-connecting-ip']`, the header Cloudflare puts the visitor's IP in.    |

## KV or a Durable Object?

- **Durable Object** (recommended): a revoked session stops working at once, and rate limits
  count every request in one place. Keys are spread over 8 objects by default; pass
  `{ shards }` to change that, once, before launch, since changing it moves keys and signs out
  sessions kept only in storage.
- **KV**: cheaper reads at the edge, but a change can take up to 60 seconds to reach other
  locations, so a signed-out session can still work there for that long. Expiries under 60
  seconds are raised to 60. KV can't count in one atomic step, so with `kvStorage` rate limits and
  account lockout count in the database, or in a Durable Object with `durableObjectRateLimit`.

## Notes

- Set `advanced.waitUntil` to `waitUntil` from `cloudflare:workers`, so emails and webhooks are sent
  after the response. See [What attackers cannot learn](email-password.md#what-attackers-cannot-learn).
- D1 has no interactive transactions, so the adapter runs each step on its own. Authward
  writes in an order that stays safe if a step fails.
- `AuthwardStore` only answers your own Worker through its binding. It checks every call:
  keys up to 512 characters, values up to 64 KiB, whole-number rules. Expired keys are
  removed by an alarm, at most once a minute, that reads only those keys. It needs a SQLite-backed
  object, so list the class under `new_sqlite_classes`.
- Rate limits and sessions use separate objects in one namespace, named `authward-limits:0` and
  `authward:0` and up, one per shard. Set `name` to change that.
- If the store fails, the rate limiter throws and the request fails, so a broken store never
  lets requests through unchecked.
- Hono is optional. Without it, call `getAuth(env).handler(request)` from your Worker's
  `fetch`.

## Related pages

- [Runtimes](runtimes.md): Node.js, Bun, Deno and edge platforms
- [Deployment and reverse proxies](../guides/deployment-and-proxies.md#cloudflare-workers-and-cloudflare-tunnel): `waitUntil`, IP headers and pooling
- [Database adapters](adapters.md): D1, Drizzle and Kysely
- [Sessions, cookies and CSRF](sessions.md#secondary-storage): secondary storage contracts
