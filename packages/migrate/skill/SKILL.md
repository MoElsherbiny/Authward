---
name: authward-migrate
description: "Move users to Authward from Better Auth, Auth.js, Clerk, Supabase, Firebase or Auth0, keeping their passwords. Use when moving users to Authward from Better Auth, Auth.js, Clerk, Supabase, Firebase or Auth0 and keeping their passwords."
---

# @authward/migrate

`@authward/migrate` moves your users to Authward from Better Auth, Auth.js, Clerk, Supabase,
Firebase or Auth0, and keeps their passwords working, so nobody has to reset one.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The
[compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/migrate @authward/core
# or
npm install @authward/migrate @authward/core
```

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Accept the old password hashes. Each one is replaced when its user next signs in:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { legacyPasswords } from '@authward/migrate'

export const auth = createAuth({
  // ...
  emailAndPassword: { enabled: true, password: legacyPasswords() },
})
```

2. Import from a script you run once. Here `rows` and `identities` are the rows of Supabase's
   `auth.users` and `auth.identities`. The dry run writes nothing and reports what would happen:

```ts
// import-users.ts
import { fromSupabase, importUsers } from '@authward/migrate'
import { auth } from './auth'

const users = fromSupabase({ users: rows, identities })

console.log(await importUsers(auth, users, { dryRun: true }))
// When the report looks right:
// await importUsers(auth, users)
```

An import that stopped can run again: users who are already there are skipped.

## What's included

- One function per source: `fromBetterAuth`, `fromAuthJs`, `fromClerk`, `fromSupabase`,
  `fromFirebase` and `fromAuth0`, plus `parseCsv` and `parseNdjson` to read exports.
- `legacyPasswords()` checks bcrypt, Better Auth and Firebase hashes, and stores a new hash after
  the first sign-in. Firebase hashes also need your project's hash settings, in `firebase`.
- `importUsers(auth, users, { dryRun })` skips users who exist, never overwrites them, and reports
  what it left out. It never imports OAuth tokens.
- `importOrganizations(auth, data)` brings over organizations with their members, teams and open
  invitations from Better Auth, Clerk and Auth0.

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

- references/migrate.md
