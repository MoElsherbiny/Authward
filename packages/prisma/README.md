# @authward/prisma

`@authward/prisma` keeps Authward's users and sessions in your own database through Prisma, for
PostgreSQL, MySQL, SQLite, SQL Server and CockroachDB.

## Install

You need Node.js 22.18 or later and Prisma 6.2 or later, or 7. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/prisma @authward/core @prisma/client @prisma/adapter-pg
# or
npm install @authward/prisma @authward/core @prisma/client @prisma/adapter-pg
```

Prisma 7 reaches the database through a driver adapter. `@prisma/adapter-pg` is the one for
PostgreSQL; the others are `@prisma/adapter-mariadb` for MySQL, `@prisma/adapter-libsql` for SQLite
and `@prisma/adapter-mssql`. Prisma 6.2 and later work without one.

## Quick start

1. Pass the adapter to `createAuth`:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { prismaAdapter } from '@authward/prisma'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from './generated/prisma/client'

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })

export const auth = createAuth({
  secret: process.env.AUTH_SECRET,
  database: prismaAdapter(new PrismaClient({ adapter })),
  emailAndPassword: { enabled: true },
})
```

2. Write the auth models to `auth.prisma`, then copy them into your Prisma schema. This works before
   the Prisma client exists:

```bash
npx @authward/cli generate
```

3. Create the tables and the client:

```bash
npx prisma migrate dev
npx prisma generate
```

Repeat steps 2 and 3 after you add a plugin or a field.

## What's included

- `prismaAdapter(prisma, options)` connects Authward to your generated `PrismaClient`. It refuses to
  start when the client lacks a model or field.
- `models: { users: 'user' }` names the client property of a table, for when it isn't the table name
  in camel case.
- `generatePrismaSchema(tables, { provider, ids })` returns the same models as the CLI, from code.

## Documentation

- [Prisma](https://authward.buildwithsherbo.com/docs/adapters/prisma)
- [Adapter reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/adapters.md#prisma)
- [Example app with Express](https://github.com/MoElsherbiny/Authward/tree/main/examples/express-prisma-app)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
