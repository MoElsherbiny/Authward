---
name: authward-mongodb
description: "MongoDB adapter for Authward, using the official MongoDB driver. Use when connecting Authward to MongoDB."
---

# @authward/mongodb

`@authward/mongodb` keeps Authward's users and sessions in your own MongoDB database, through the
official `mongodb` driver.

## Install

You need Node.js 22.18 or later, MongoDB 6 or newer, and version 6 or 7 of the `mongodb` driver. The
[compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/mongodb @authward/core mongodb
# or
npm install @authward/mongodb @authward/core mongodb
```

## Quick start

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { mongodbAdapter } from '@authward/mongodb'
import { MongoClient } from 'mongodb'

const client = new MongoClient(process.env.MONGODB_URL!)

export const auth = createAuth({
  secret: process.env.AUTH_SECRET,
  database: mongodbAdapter(client.db(), { client }),
  emailAndPassword: { enabled: true },
})
```

There are no tables to create: the adapter makes its indexes on start-up. Passing `client` turns on
transactions, which need a replica set or a sharded cluster (Atlas has both). On a standalone
server, leave it out.

## What's included

- `mongodbAdapter(db, options)`: full Authward adapter backed by the official MongoDB driver.
- Pass `client` to enable multi-document transactions (requires a MongoDB replica set or Atlas).
- Automatically creates unique and lookup indexes on start-up; set `createIndexes: false` to manage
  indexes manually.
- Wraps all filter values under explicit query operators such as `$eq` to prevent NoSQL operator
  injection.
- Uses string IDs (`advanced.generateId: 'serial'` is not supported).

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
