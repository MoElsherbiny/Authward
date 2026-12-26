# Supabase

This guide keeps Authward's users and sessions in a Supabase database. Supabase is PostgreSQL, so use
the [Drizzle or Kysely adapter](../api/adapters.md) with your Supabase connection string. You don't
need Supabase Auth. To bring its users along, see [Move your users](migrating.md).

## Set it up

1. In Supabase, open **Connect** and copy the connection string. Use the transaction
   pooler (port 6543) for serverless functions and the direct or session string for a
   long-running server.
2. Set `DATABASE_URL` and `AUTH_SECRET` (from `npx @authward/cli secret`) in your environment.
3. Install the packages. This guide uses Kysely:

```sh
pnpm add @authward/core @authward/kysely kysely pg
```

4. Create the adapter:

```ts
import { createAuth } from '@authward/core'
import { kyselyAdapter } from '@authward/kysely'
import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

export const auth = createAuth({
  database: kyselyAdapter(new Kysely({ dialect: new PostgresDialect({ pool }) }), {
    type: 'postgres',
  }),
  emailAndPassword: { enabled: true },
})
```

5. Run `npx @authward/cli migrate` to create the tables. With Drizzle, run
   `npx @authward/cli generate` and then your usual Drizzle migration.
6. Turn on row level security, as below.

With the transaction pooler, set `prepare: false` if you use `postgres.js` through Drizzle,
because the pooler does not keep prepared statements.

## Close the Data API

The tables live in the `public` schema, which the Supabase Data API can serve to anyone with your
public key. Turn on row level security for every Authward table and add no policies, so the API can't
read them. In the SQL editor, repeat this for each table, and again when a plugin adds one:

```sql
alter table "user" enable row level security;
alter table "session" enable row level security;
alter table "account" enable row level security;
alter table "verification" enable row level security;
```

Authward connects as the owner of the tables, which bypasses those rules.
