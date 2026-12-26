# @authward/workers

`@authward/workers` runs Authward on Cloudflare Workers with Cloudflare's own storage: a D1 database
for accounts, and Durable Objects or KV for sessions and rate limits.

## Install

You need a Cloudflare Workers project, Kysely 0.28 or 0.29, and Node.js 22.18 or later for its
tools. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/workers @authward/core @authward/kysely kysely
# or
npm install @authward/workers @authward/core @authward/kysely kysely
```

## Quick start

1. Write the Worker. Bindings arrive with each request, so `workersAuth` builds Authward once per
   `env`:

```ts
// src/index.ts
import { createAuth } from '@authward/core'
import {
  CLOUDFLARE_IP_HEADERS,
  d1Adapter,
  durableObjectRateLimit,
  durableObjectStorage,
  workersAuth,
} from '@authward/workers'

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

export default { fetch: (request: Request, env: Env) => getAuth(env).handler(request) }
```

2. Add the bindings:

```jsonc
// wrangler.jsonc
{
  "d1_databases": [{ "binding": "DB", "database_name": "auth", "database_id": "<your id>" }],
  "durable_objects": { "bindings": [{ "name": "AUTH_STORE", "class_name": "AuthwardStore" }] },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["AuthwardStore"] }]
}
```

3. Put `AUTH_SECRET` in `.dev.vars` for local runs, and set it with
   `npx wrangler secret put AUTH_SECRET` for the live Worker.
4. Create the tables as the [Workers
guide](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/workers.md#create-the-tables)
   shows. D1 is reached only from inside a Worker, so the CLI writes SQL and Wrangler applies it.

## What's included

- `workersAuth(create)` builds Authward once per `env` and reuses it.
- `d1Adapter(env.DB)` is the database adapter for D1. `D1Dialect` is the Kysely dialect behind it,
  for your own queries.
- `durableObjectStorage(namespace)` keeps sessions in Durable Objects, so a revoked session stops
  working at once everywhere. `durableObjectRateLimit(namespace)` counts rate limits there. Both
  need the `AuthwardStore` class.
- `kvStorage(namespace)` keeps sessions in KV instead. A change can take up to 60 seconds to reach
  other locations, so don't use it for rate limits.
- `CLOUDFLARE_IP_HEADERS` names the header with the visitor's IP, which rate limits need.

## Production notes

- Store `AUTH_SECRET` as a Worker secret (`npx wrangler secret put AUTH_SECRET`) and set `AUTH_URL`
  to your public `https://` origin.
- Always pass `advanced: { ipAddressHeaders: CLOUDFLARE_IP_HEADERS }` so rate limits read
  `cf-connecting-ip`.
- Use Durable Objects (`durableObjectStorage` / `durableObjectRateLimit`) for immediate session
  revocation and rate limiting; KV is eventually consistent and should not be used for rate limits.

## Documentation

- [Cloudflare Workers](https://authward.buildwithsherbo.com/docs/integrations/cloudflare-workers)
- [Workers reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/workers.md)
- [Example app with Hono, Drizzle and D1](https://github.com/MoElsherbiny/Authward/tree/main/examples/hono-d1-app)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
