---
name: authward-kysely
description: "Kysely adapter for Authward: PostgreSQL, MySQL, SQLite and SQL Server, with migrations. Use when connecting Authward through Kysely or creating tables with npx @authward/cli migrate."
---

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

## Rules for every change

- Read the secret from AUTH_SECRET. Never write a secret, token or password into code, logs or
  error messages.
- Keep the defaults: secure cookies, CSRF origin checks, rate limits and hashed tokens are on
  for a reason. Turn one off only when the person asks, and say what it costs.
- Check the session on the server for every protected route or action. Hiding a button in the
  browser is not access control.
- Pass user input through the endpoints, which validate it. Never build SQL or queries by hand
  from it.
- Run `npx @authward/cli generate` (or `migrate` for Kysely) after adding a plugin, since plugins
  add tables.

## More

Full docs: https://authward.buildwithsherbo.com/docs. The reference files next to this one hold the API pages:

- references/adapters.md
