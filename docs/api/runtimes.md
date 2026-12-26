# Runtimes: Node, Bun, Deno and edge platforms

Where Authward runs, and how to serve it there. The core, client and plugins use only web-standard
APIs: `Request`, `Response`, `fetch`, Web Crypto, `TextEncoder` and `URL`. So the same `auth.handler`
runs everywhere a `(request: Request) => Promise<Response>` function does. Every runtime-neutral
package is verified in CI to ship without `node:*` imports or Node-only globals such as `Buffer` or
`process`.

| Runtime                    | How to serve `auth.handler`                      | Notes                                                 |
| -------------------------- | ------------------------------------------------ | ----------------------------------------------------- |
| Node 22.18+                | `@authward/node`, or a framework adapter         | Express 4 and 5, Fastify, Koa, NestJS                 |
| Bun                        | `Bun.serve({ fetch: auth.handler })`             | Hono and Elysia work too                              |
| Deno and Deno Deploy       | `Deno.serve(auth.handler)`                       | Import packages with `npm:` specifiers                |
| Cloudflare Workers         | `@authward/workers`                              | D1, KV and Durable Objects, see [Workers](workers.md) |
| Vercel Functions           | A framework route, or `export default { fetch }` | The default Node runtime is recommended               |
| Netlify Functions and Edge | `export default auth.handler`                    | Edge Functions run on Deno                            |

## What is tested

CI runs these on every change:

- **Node.js 22, 24 and 26:** the whole test suite. The example apps run on 24.
- **Bun 1.5:** one full flow over HTTP: migration, sign-up, session, sign-out, a wrong password and
  sign-in. It uses the built-in scrypt hasher, and `bun:sqlite` through `@authward/kysely`.
- **Deno 2.9:** the same flow, with `node:sqlite`.
- **Cloudflare Workers:** inside workerd, the open-source runtime Workers is built on:
  - the shared adapter suite on D1 and, through Drizzle, on a Durable Object's SQLite
  - the shared storage suite on KV and Durable Objects
  - the shared integration suite on D1 with Durable Object sessions

The flow is [`examples/fetch-app/src/flow.ts`](https://github.com/MoElsherbiny/Authward/blob/main/examples/fetch-app/src/flow.ts).
You can run it on your own version of Bun or Deno.

Not tested automatically: plugins, other databases and framework adapters on Bun and Deno, a
deployed Worker on Cloudflare's own network, and Vercel, Netlify and Deno Deploy. A Workers test
also skips what the platform can't do: D1 has no interactive transactions, and KV can't count and
keeps every key for at least 60 seconds.

## Bun

```ts
// server.ts
import { auth } from './auth'

Bun.serve({
  port: 3000,
  fetch: (request) => {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/auth/')) return auth.handler(request)
    return new Response('Not found', { status: 404 })
  },
})
```

Bun's built-in SQLite works with the Kysely or Drizzle adapter.

## Deno

```ts
// server.ts
import { createAuth } from 'npm:@authward/core'
import { kyselyAdapter } from 'npm:@authward/kysely'
import { Kysely, PostgresDialect } from 'npm:kysely'
import pg from 'npm:pg'

const pool = new pg.Pool({ connectionString: Deno.env.get('DATABASE_URL') })
const db = new Kysely({ dialect: new PostgresDialect({ pool }) })

export const auth = createAuth({
  secret: Deno.env.get('AUTH_SECRET'),
  baseURL: 'https://example.com',
  database: kyselyAdapter(db, { type: 'postgres' }),
})

Deno.serve((request) => {
  const url = new URL(request.url)
  return url.pathname.startsWith('/api/auth/')
    ? auth.handler(request)
    : new Response('Not found', { status: 404 })
})
```

Run it with `deno run --allow-net --allow-env server.ts`, plus `--allow-read` and
`--allow-write` only if your database needs local files. Deno's permissions keep the auth server
from reaching anything else.

## Vercel

With Next.js, SvelteKit, Nuxt, Astro and the other frameworks, use their adapters as usual. For a
plain function:

```ts
// api/auth/[...all].ts
import { auth } from '../../lib/auth'

export default { fetch: auth.handler }
```

Vercel recommends its default Node runtime over the older Edge runtime. Authward works on
both.

## Netlify

```ts
// netlify/functions/auth.ts, or netlify/edge-functions/auth.ts
import type { Config } from '@netlify/functions'
import { auth } from '../../lib/auth'

export default auth.handler
export const config: Config = { path: '/api/auth/*' }
```

## Things that differ by runtime

- **Client IP.** Rate limits need the client's address. Set `advanced.ipAddressHeaders` to the
  header your platform sets, such as `cf-connecting-ip` on Cloudflare or `x-nf-client-connection-ip`
  on Netlify. `CLIENT_IP_HEADERS` in `@authward/core` has the common ones. Never trust a header that
  clients can set themselves. The Node.js integrations use the address that connected when no header
  is set. `Bun.serve` and `Deno.serve` don't pass it on, so without a header, call
  `setConnectionAddress(request, address)` from `@authward/core` before `auth.handler`. See
  [Client IP and user agent](sessions.md#client-ip-and-user-agent).
- **Secrets.** Read `AUTH_SECRET` from the platform's secret store (`Deno.env`, `process.env`,
  Workers bindings). Never put it in client code or commit it.
- **Password hashing.** The built-in scrypt hasher uses the runtime's native scrypt on Node.js 22.3 and
  later, Bun, Deno, and Workers with `nodejs_compat`. Elsewhere it runs in TypeScript, which gives the
  same hashes several times slower. Hashing is CPU-heavy by design, so check your platform's CPU limit.
  See [Password hashing](email-password.md#password-hashing).
- **Node-only packages.** `@authward/node`, `@authward/fastify`, `@authward/koa`,
  `@authward/nestjs`, `@authward/adonisjs`, `@authward/saml`, `@authward/prisma`,
  `@authward/mongodb`, the CLI and `@authward/desktop/electron` need Node or a runtime with
  Node compatibility, such as Bun or Deno with `node:` imports.

## JSR and Deno

On Deno, import Authward packages from npm with `npm:` specifiers (`npm:@authward/core`,
`npm:@authward/kysely`, and so on) as shown above — npm is the live registry for all runtimes.
Runtime-neutral packages also maintain `isolatedDeclarations` types and draft `jsr.json` manifests
(`pnpm check:jsr`) in preparation for a future JSR release once explicit relative extensions and
JSR import-map publishing are completed. Contributors changing runtime-neutral packages should
follow [Runtime and JSR checks](../../CONTRIBUTING.md#runtime-and-jsr-checks).

## Related pages

- [Cloudflare Workers](workers.md): D1, KV and Durable Objects
- [Deployment and reverse proxies](../guides/deployment-and-proxies.md): IP headers, `baseURL` and `waitUntil`
- [Framework integrations](integrations.md) and [Full-stack frameworks](fullstack.md)
- [Compatibility](../reference/compatibility.md): tested runtime and package versions
