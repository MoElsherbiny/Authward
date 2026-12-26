# @authward/drizzle

`@authward/drizzle` keeps Authward's users and sessions in your own database through Drizzle ORM,
for PostgreSQL, MySQL, SQLite, libSQL and Cloudflare D1.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need
`drizzle-orm` 0.40 to 0.45 and the driver of your database. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/drizzle @authward/core drizzle-orm pg
# or
npm install @authward/drizzle @authward/core drizzle-orm pg
```

`pg` is the driver for PostgreSQL, which the quick start uses. Replace it for another database.

## Quick start

1. Pass the adapter to `createAuth`:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { drizzleAdapter } from '@authward/drizzle'
import { drizzle } from 'drizzle-orm/node-postgres'

const db = drizzle(process.env.DATABASE_URL!)

export const auth = createAuth({
  secret: process.env.AUTH_SECRET,
  database: drizzleAdapter(db, { provider: 'pg' }),
  emailAndPassword: { enabled: true },
})
```

2. Write the schema for your options and plugins to `auth-schema.ts`, and list that file in your
   Drizzle Kit config:

```bash
npx @authward/cli generate
```

3. Create the tables:

```bash
npx drizzle-kit generate
npx drizzle-kit migrate
```

Repeat steps 2 and 3 after you add a plugin or a field.

## What's included

- `drizzleAdapter(db, options)` with `provider` set to `pg`, `mysql` or `sqlite`. Use `sqlite` for
  libSQL and Cloudflare D1 too.
- `schema` is optional. Pass the generated `auth-schema.ts` to have it checked at start-up. Without
  it, the adapter works the tables out from your options.
- Set `transactions: false` for drivers without interactive transactions, such as Cloudflare D1 and
  Neon HTTP.

## Documentation

- [Drizzle](https://authward.buildwithsherbo.com/docs/adapters/drizzle-postgres)
- [Adapter reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/adapters.md#drizzle)
- [Example app with Next.js](https://github.com/MoElsherbiny/Authward/tree/main/examples/next-drizzle-app)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
