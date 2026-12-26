# @authward/memory

`@authward/memory` keeps Authward's data in memory, for tests, demos and prototypes that need no
database. Everything is gone when the process stops, so don't use it for real users.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The
[compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/memory @authward/core
# or
npm install @authward/memory @authward/core
```

## Quick start

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { memoryAdapter, memoryStorage } from '@authward/memory'

export const database = memoryAdapter()

export const auth = createAuth({
  secret: process.env.AUTH_SECRET,
  database,
  secondaryStorage: memoryStorage(), // optional: sessions and rate limits in memory too
  emailAndPassword: { enabled: true },
})
```

In a test, `database.dump()` returns a copy of every table to check.

## What's included

- `memoryAdapter({ initial })`: supports every `where` operator, `AND`/`OR` clauses, sorting,
  offset, and limit.
- Deep-copies rows on read and write so tests cannot mutate stored records by accident.
- Transactional snapshot rollback whenever a `transaction` callback throws.
- `memoryStorage()`: in-memory `SecondaryStorage` implementation with TTL expiry.
- Next.js and other dev servers can load your auth file more than once. Keep one adapter on
  `globalThis`, as `npx @authward/cli init` does, or a page may not see an account made through a
  route.
- For tests and local prototypes only: data is not persisted across restarts or shared across
  processes.

## Documentation

- [Memory](https://authward.buildwithsherbo.com/docs/adapters/memory)
- [Adapter reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/adapters.md)
- [Testing your app](https://github.com/MoElsherbiny/Authward/blob/main/docs/guides/testing-your-app.md)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
