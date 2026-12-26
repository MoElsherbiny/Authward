# @authward/kysely

`@authward/kysely` keeps Authward's users and sessions in your own database through Kysely, and
creates the tables for you, for PostgreSQL, MySQL, SQLite, Cloudflare D1 and SQL Server.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need
Kysely 0.28 or 0.29 and the driver of your database. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/kysely @authward/core kysely pg
# or
npm install @authward/kysely @authward/core kysely pg
```

`pg` is the driver for PostgreSQL, which the quick start uses. Replace it for another database.

## Quick start

1. Pass the adapter to `createAuth`:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { kyselyAdapter } from '@authward/kysely'
import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const db = new Kysely({ dialect: new PostgresDialect({ pool }) })

export const auth = createAuth({
  secret: process.env.AUTH_SECRET,
  database: kyselyAdapter(db, { type: 'postgres' }),
  emailAndPassword: { enabled: true },
})
```

2. Create the tables. The command shows the SQL and asks before it runs:

```bash
npx @authward/cli migrate
```

Run it again after you add a plugin or a field.

## What's included

- `kyselyAdapter(db, { type })` for `postgres`, `mysql`, `sqlite` and `mssql`. For Cloudflare D1,
  use `d1Adapter` from `@authward/workers`.
- `getMigrations(db, { type, tables, ids })` returns the plan that `npx @authward/cli migrate` runs:
  `compile()` gives the SQL and `run()` applies it.
- `generateSchemaSQL(...)` returns the `CREATE TABLE` statements for a fresh database, or only what
  an existing one lacks.
- Migrations only add tables, columns, unique constraints and indexes. They never drop anything.

## Documentation

- [Kysely](https://authward.buildwithsherbo.com/docs/adapters/kysely)
- [Adapter reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/adapters.md#kysely)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
