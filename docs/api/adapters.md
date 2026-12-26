# Database adapters

Authward keeps users, sessions, accounts and verification tokens in your own database, through an
adapter. Pick the one for the ORM or driver you already use, pass it to `createAuth` as `database`,
and create the tables. `npx @authward/cli init` can do all three. Every adapter passes the same
shared test suite, so they all behave the same way: the same `where` operators, sorting, paging,
unique columns and pairs, atomic counts and transactions.

| Adapter             | Databases                                            | Create the tables            |
| ------------------- | ---------------------------------------------------- | ---------------------------- |
| `@authward/drizzle` | PostgreSQL, MySQL, SQLite, libSQL, Cloudflare D1     | `npx @authward/cli generate` |
| `@authward/kysely`  | PostgreSQL, MySQL, SQLite, Cloudflare D1, SQL Server | `npx @authward/cli migrate`  |
| `@authward/workers` | Cloudflare D1, with no ORM                           | `npx @authward/cli generate` |
| `@authward/prisma`  | PostgreSQL, MySQL, SQLite, SQL Server, CockroachDB   | `npx @authward/cli generate` |
| `@authward/mongodb` | MongoDB 6 or newer                                   | Indexes are made for you     |
| `@authward/memory`  | Memory only, for tests and demos                     | Nothing to do                |

The commands are part of [`@authward/cli`](cli.md): run them as `npx @authward/cli generate`. The tested
versions of each ORM and driver are in [Compatibility](../reference/compatibility.md).

What CI runs the shared suite on:

| Adapter | Real engines                                              | Not run in CI                                  |
| ------- | --------------------------------------------------------- | ---------------------------------------------- |
| Kysely  | PostgreSQL, MySQL, SQL Server, SQLite, PGlite             | CockroachDB                                    |
| Drizzle | MySQL, SQLite, libSQL, PGlite                             | A PostgreSQL server, `bun:sqlite`              |
| Prisma  | PGlite, SQLite through libSQL                             | MySQL, SQL Server and CockroachDB servers      |
| MongoDB | MongoDB 8 as a replica set                                | Standalone servers, which have no transactions |
| Workers | D1, KV and Durable Objects in `workerd` through Miniflare | A deployed Worker                              |

Every query uses bound parameters. No adapter builds SQL from strings.

## Drizzle

```ts
import { createAuth } from '@authward/core'
import { drizzleAdapter } from '@authward/drizzle'
import { drizzle } from 'drizzle-orm/node-postgres'
import * as schema from './db/schema'

const db = drizzle(process.env.DATABASE_URL!, { schema })

export const auth = createAuth({ database: drizzleAdapter(db, { provider: 'pg', schema }) })
```

- `provider` is `pg`, `mysql` or `sqlite` (also libSQL and Cloudflare D1).
- `schema` is optional. Without it the adapter builds the tables itself, with the same
  column types that `npx @authward/cli generate` writes.
- When you pass `schema`, the adapter checks it at start-up and names any table or column it
  lacks.
- Set `transactions: false` for drivers without interactive transactions, such as D1 and
  Neon HTTP.
- With a synchronous SQLite driver, such as better-sqlite3 or `bun:sqlite`, the adapter opens
  transactions itself and its other queries wait until they end. Queries you run on the same
  connection from your own code don't wait, so give them their own connection if they write.
- In a Durable Object with `drizzle-orm/durable-sqlite`, transactions use the object's storage.
- On MySQL, use mysql2, PlanetScale or TiDB Serverless. drizzle-kit can't set a collation, so
  create the database with `COLLATE utf8mb4_bin`; see [Letter case and accents](#letter-case-and-accents).
- To keep the tables in a PostgreSQL schema such as `auth`, pass `databaseSchema: 'auth'`, or
  run `generate --schema auth` and pass the file as `schema`.

## Kysely

```ts
import { createAuth } from '@authward/core'
import { kyselyAdapter } from '@authward/kysely'
import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'

const db = new Kysely({
  dialect: new PostgresDialect({
    pool: new pg.Pool({ connectionString: process.env.DATABASE_URL }),
  }),
})

export const auth = createAuth({ database: kyselyAdapter(db, { type: 'postgres' }) })
```

- `type` is `postgres`, `mysql`, `sqlite` or `mssql`.
- `getMigrations(db, { type, tables, ids })` returns the plan that `npx @authward/cli migrate`
  runs: `compile()` shows the SQL and `run()` applies it. It only adds missing tables, columns,
  unique constraints and indexes, and never drops anything. It runs in one transaction, except
  on MySQL and D1, and a run that failed can be run again.
- A new column with a fixed `defaultValue` gives existing rows that value. A new column without
  one stays nullable.
- `generateSchemaSQL(...)` returns the `CREATE TABLE` statements for a fresh database, or, with
  `existing`, only what those tables lack.
- `schema: 'auth'` keeps the tables in that PostgreSQL or SQL Server schema. Without it,
  migrations look only at the connection's own schema, so Supabase's `auth.users` is never taken
  for yours.
- Dates in MySQL are written and read as UTC, whatever time zone the pool uses. Create your pool
  with `timezone: 'Z'` so your own queries agree.
- Set `transactions: false` for databases without interactive transactions. Each step then
  runs on its own. `d1Adapter` from [`@authward/workers`](workers.md) does this for D1.

## Prisma

```ts
import { createAuth } from '@authward/core'
import { prismaAdapter } from '@authward/prisma'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/prisma/client'

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })

export const auth = createAuth({ database: prismaAdapter(new PrismaClient({ adapter })) })
```

Prisma 7 needs a driver adapter: `@prisma/adapter-pg`, `@prisma/adapter-mariadb` for MySQL,
`@prisma/adapter-libsql` for SQLite or `@prisma/adapter-mssql`. Prisma 6.2 and later work
without one.

To create the tables:

1. Run `npx @authward/cli generate` to write `auth.prisma`. The CLI takes the database from your
   datasource; pass `--provider mysql` to name it yourself.
2. Copy the models into your schema, or keep the file in a multi-file schema.
3. On SQL Server, add `previewFeatures = ["partialIndexes"]` to your generator block: optional unique
   columns need it.
4. Run `npx prisma migrate dev`, then `npx prisma generate`.

- `provider` names the database. Left out, the adapter reads it from the client.
- The adapter refuses to start when the generated client lacks a model or field.
- `models` maps a table to a client property. By default the adapter uses the property named after each
  table in camel case. Pass `models: { users: 'user' }` when `model User` maps to the `users` table.

## MongoDB

```ts
import { createAuth } from '@authward/core'
import { mongodbAdapter } from '@authward/mongodb'
import { MongoClient } from 'mongodb'

const client = new MongoClient(process.env.MONGODB_URL!)

export const auth = createAuth({ database: mongodbAdapter(client.db(), { client }) })
```

- Pass `client` to turn on transactions. They need a replica set or Atlas.
- The adapter creates the unique and lookup indexes the first time it is used. Set
  `createIndexes: false` to manage them yourself.
- Every filter value goes under an operator such as `$eq`, so user input can never become
  a query operator.
- MongoDB makes its own ids, so `advanced.generateId: 'serial'` is not supported.

## Memory

```ts
import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'

export const auth = createAuth({ database: memoryAdapter() })
```

Everything is lost when the process stops, so use it for tests and demos only.

## Letter case and accents

Emails, domains and provider ids are compared exactly. MySQL and SQL Server ignore letter case by
default, and MySQL ignores accents too, so `victim@exámple.com` would match
`victim@example.com`. The Kysely adapter creates its text columns with a binary collation, and the
Drizzle adapter compares again by bytes in each query. Drizzle's and Prisma's schema files can't
set a collation, so create a MySQL database for them with one:

```sql
CREATE DATABASE app CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;
```

Authward also compares emails and provider ids again in code after it looks up an account.

## Table names, column names and extra fields

```ts
createAuth({
  database,
  models: { user: { modelName: 'users', fields: { emailVerified: 'email_verified' } } },
  user: { additionalFields: { company: { type: 'string', required: false } } },
  advanced: { generateId: 'uuid' }, // 'random' (default), 'uuid', 'serial' or a function
})
```

`npx @authward/cli generate` and `npx @authward/cli migrate` read these options, and every adapter
maps the names for you. Run the command again after you add a plugin or a field. Your code keeps
using the field names, and the extra fields are typed on the server and in the client; see
[Extra fields](client.md#extra-fields).

## Security

- **Bound parameters everywhere.** Every SQL adapter binds query values instead of interpolating
  strings, and `@authward/mongodb` wraps every filter value under explicit operators (`$eq`, `$in`,
  etc.) so user input cannot inject query operators.
- **Exact case and accent matching.** Emails, domains and provider IDs are compared strictly in
  code after lookup. On MySQL with Drizzle or Prisma, create the database with
  `COLLATE utf8mb4_bin` so unique indexes match Authward's exact comparisons.
- **Fail-closed startup checks.** Drizzle (when given `schema`) and Prisma verify that every
  expected table and column exists at startup instead of silently dropping fields.
- **Atomic concurrency.** Single-use tokens, attempt budgets and counters rely on conditional
  writes and atomic `increment` operations tested by `runAdapterSuite`.

## Your own adapter

See [Build an adapter](../guides/community-adapter.md).

## Related pages

- [CLI](cli.md#generate): generating schemas and running migrations
- [Cloudflare Workers](workers.md): `d1Adapter` and Durable Object storage
- [Shared storage with Redis](../guides/shared-storage.md): secondary storage for sessions and rate limits
- [Compatibility](../reference/compatibility.md): tested ORM and driver versions
