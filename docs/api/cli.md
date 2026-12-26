# CLI

`@authward/cli` reads your `auth.ts` and writes or applies the tables it needs, including
the tables of every plugin you turned on.

```bash
npx @authward/cli init       # set up Authward in your project, step by step
npx @authward/cli skills add # add the AI agent skills of your installed packages
npx @authward/cli generate   # write a Drizzle schema, Prisma models or SQL
npx @authward/cli migrate    # apply missing tables, columns and indexes (Kysely)
npx @authward/cli secret     # print a new AUTH_SECRET
npx @authward/cli reseal     # after a secret rotation, move stored values to the new secret
npx @authward/cli doctor     # check your setup for security mistakes
npx @authward/cli@latest upgrade # move every Authward package to the newest version
npx @authward/cli ui add sign-in   # copy the React sign-in screen into your app
npx @authward/cli mcp        # serve the docs of your installed packages to AI tools
npx @authward/cli --version        # the version of the CLI
npx @authward/cli migrate --help   # the options of one command
```

Run them in your project's folder. Always include the `@authward/cli` scope
(`npx @authward/cli <command>`): invoking an unscoped `authward` package with `npx` would resolve
an unrelated package name and is a typosquatting risk.

An option that a command doesn't take is an error that names the command it belongs to.

## init

Sets up Authward in an existing project. It asks a few questions, shows what it will do,
and changes nothing until you say yes.

```bash
npx @authward/cli init
```

It starts with the kind of setup:

- **Quick Start** is a local demo in memory. It loses accounts and sessions on restart.
- **Production Setup** needs a real database, and adds deployment checks to the auth file.
- **Custom Setup** is your own combination.

The CLI detects common dependencies in the current project. Review the framework, package manager and
database before accepting. With flags, it asks less:

```bash
npx @authward/cli init --mode quick --framework next --preview
npx @authward/cli init --mode production --framework hono --database postgres --orm drizzle --yes
npx @authward/cli init --mode custom --framework koa --database sqlite --methods password,github --features passkey,audit --preview
```

The other questions are:

1. **Framework:** Next.js, Hono, Cloudflare Workers, Express, Fastify, NestJS, Node.js,
   Koa, Elysia, AdonisJS, SvelteKit, Astro, Nuxt, Qwik, SolidStart, TanStack Start and React Router.
   For Remix use the React Router integration. Install the framework in your app first.
2. **Database:** PostgreSQL, MySQL, SQLite, Turso (libSQL), SQL Server, Cloudflare D1, MongoDB
   or in memory. Workers offer D1, PostgreSQL, Turso and in memory.
3. **ORM:** Drizzle, Prisma or Kysely, asked only when more than one fits. The one your project
   already uses is the default. D1 and Turso work with Drizzle and Kysely, and SQL Server with
   Prisma. A Worker reaches Turso through Drizzle.
4. **Screens:** none, or the React, Vue, Solid, Svelte, Angular or React Native kit.
5. **Sign-in and plugins:** password, Google and GitHub, plus independent two-factor,
   passkey and audit options. Two-factor needs password sign-in, and users add passkeys after signing
   in. For other providers, edit the generated file; see [social sign-in](social.md).
6. **Email:** Resend, Postmark, SendGrid, Amazon SES, SMTP, or links printed in the terminal. The
   printed links work only on localhost, so a live app can't leak them into its logs. Workers have no
   SMTP.
7. **Host:** Vercel, Cloudflare, Fly.io or your own proxy. It sets `advanced.ipAddressHeaders`, the
   header with the visitor's IP. Without it, visitors behind a proxy share one looser rate limit on
   sign-in and have none elsewhere.
8. **AI agent skills:** on by default. See [skills](#skills).

Then it installs only the packages your answers need, with the package manager your lockfile
shows. Authward packages get the version of the CLI, or the one your project already uses, so they
always match. ORMs and drivers get the major version Authward is tested with. It writes:

| File                                       | When                            |
| ------------------------------------------ | ------------------------------- |
| `auth.ts` (`lib/auth.ts` on Next.js)       | always                          |
| `app/api/auth/[...all]/route.ts`           | Next.js                         |
| the auth route, or `src/hooks.server.ts`   | the full-stack frameworks       |
| `auth-client.ts`                           | Next.js, or when you pick a kit |
| `drizzle.config.ts`                        | Drizzle                         |
| `prisma/schema.prisma`, `prisma.config.ts` | Prisma                          |

The files go under `src` when your project has it. Then it prints the steps that are left. In short:

1. Serve the auth routes. The CLI writes the route for Next.js, Astro, Nuxt, Qwik, SolidStart, TanStack
   Start and React Router, and a server hook for SvelteKit. For the others it prints the lines to add to
   your server.
2. Set `DATABASE_URL`, and the client id and secret of each provider you picked. Keep these values out of
   flags. Register each provider's [callback URL](social.md#callback-url).
3. [Create the tables](#creating-the-tables). `init` never touches your database.
4. Start your app and sign in.
5. Before you deploy, run [`doctor --production`](#doctor) with the settings of the deployment.

With Production Setup the live server refuses to start until `AUTH_URL` is a public HTTPS origin and
every OAuth and email setting is there. On most frameworks that check runs only when `NODE_ENV` is
`production`, so set it on your server. SvelteKit and Astro use their own production flag. The CLI,
local development and `next build` work without those settings. `next build` still loads the file,
so give your CI an `AUTH_SECRET` and a `DATABASE_URL`.

### Files you already have

Existing files are kept. For a SvelteKit hook that imports a single local handler and
exports it as `handle`, the wizard can show the proposed changes and ask separately
before composing the hooks. Declining leaves the hook alone. Other layouts require manual
integration. If the file changes during installation, review it again. After an approved
edit, compare the file with `src/hooks.server.ts.authward.bak` before restoring any lines.
If installation fails, review your package manifest and lockfile before retrying.

### Preview

Use `--preview` to inspect a plan without writing files or installing dependencies. Supply
any missing framework and database choices with flags. Neither preview nor `--yes` approves
existing application code edits. `--no-install` still writes files.

### The secret

`init` creates a random `AUTH_SECRET` and adds it to `.env.local` (Next.js), `.dev.vars`
(Workers) or `.env`, but only when your `.gitignore` already ignores that file. Otherwise it
prints the command to make one, and leaves linked files alone. Check that the file is not already
tracked. A secret that is already there is kept.

### Development

The generated file sets no address. Authward then accepts the one your dev server runs on, so any
port works. Set `AUTH_URL` before you deploy.

Not every server reads `.env`. SvelteKit and Astro files read their settings through
`$env/dynamic/private` and `astro:env/server`. Plain Node.js servers need
`node --env-file=.env <file>`, and Nest `nest start --env-file .env`. The steps `init` prints name
the right command.

### Creating the tables

- **Drizzle:** `npx @authward/cli generate`, `drizzle-kit generate`, then `drizzle-kit migrate`. The
  config lists only the auth tables in `tablesFilter`, so Drizzle Kit leaves the other tables of the
  database alone. When you already have a config, `init` keeps it and prints what to add.
- **Prisma:** `npx @authward/cli generate --output prisma/auth.prisma`. The auth models go in
  `prisma/auth.prisma`, next to your own `schema.prisma`. `generate` works before the Prisma client
  exists. Then run `prisma migrate dev` and `prisma generate`.
- **Kysely:** `npx @authward/cli migrate`.
- **MySQL with Drizzle or Prisma:** create the database with `COLLATE utf8mb4_bin`, because ids and
  tokens differ by case.

### Cloudflare Workers

Workers read bindings from `env` on each request, so the auth file exports `getAuth(env)`
and `authOptions` instead of one `auth` instance. Use `getAuth(c.env)` in your routes. The
CLI reads `authOptions` to generate the schema, so pass `--adapter drizzle --provider sqlite`
for D1.

A Worker must not share a PostgreSQL connection between requests. That setup exports
`withAuth(env, context, use)`, which opens a pool for one request and closes it after the response.
Rate limits and account lockout count in the database, by the `cf-connecting-ip` header. To count in
a Durable Object instead, see [Workers](workers.md). `AuthwardStore` must be listed under
`new_sqlite_classes`.

### Options for init

| Option               | Meaning                                                                                                                                                                                  |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--mode <name>`      | `quick`, `production` or `custom`                                                                                                                                                        |
| `--preview`          | Show a plan without changes                                                                                                                                                              |
| `--methods <list>`   | Comma-separated `password`, `google`, `github`                                                                                                                                           |
| `--features <list>`  | Comma-separated `two-factor`, `audit`, `passkey`, or `none`                                                                                                                              |
| `--framework <name>` | `next`, `hono`, `cloudflare`, `express`, `fastify`, `nestjs`, `node`, `koa`, `elysia`, `adonisjs`, `sveltekit`, `astro`, `nuxt`, `qwik`, `solid-start`, `tanstack-start`, `react-router` |
| `--database <name>`  | `postgres`, `mysql`, `sqlite`, `turso`, `sqlserver`, `d1`, `mongodb` or `memory`                                                                                                         |
| `--orm <name>`       | `drizzle`, `prisma` or `kysely`                                                                                                                                                          |
| `--ui <name>`        | `none`, `react`, `vue`, `solid`, `svelte`, `angular` or `native`                                                                                                                         |
| `--email <name>`     | `console`, `resend`, `postmark`, `sendgrid`, `ses`, `smtp` or `none`                                                                                                                     |
| `--host <name>`      | `vercel`, `cloudflare`, `fly`, `proxy` or `unknown`                                                                                                                                      |
| `--no-plugins`       | leave out two-factor and the audit log                                                                                                                                                   |
| `--no-skills`        | leave out the AI agent skills                                                                                                                                                            |
| `--agent <name>`     | `all`, `claude` (`.claude/skills`) or `agents` (`.agents/skills`)                                                                                                                        |
| `--pm <name>`        | `npm`, `pnpm`, `yarn` or `bun`                                                                                                                                                           |
| `--no-install`       | write the files only                                                                                                                                                                     |
| `--yes`              | take the defaults and don't ask, for scripts and CI                                                                                                                                      |

Without a terminal, `init` needs `--yes`, so a CI job never waits on a question:

```bash
npx @authward/cli init --yes --framework next --database postgres --orm drizzle
```

## skills

Every Authward package ships an AI agent skill: a `SKILL.md` with the package's API, the
security rules to keep, and reference pages from these docs. Coding agents such as Claude
Code read it when they work on your auth code.

```bash
npx @authward/cli skills add             # copy the skills of every installed package
npx @authward/cli skills add --agent claude
npx @authward/cli skills add --overwrite # refresh them after an upgrade
```

The skills go to `.claude/skills/authward-<package>/` and `.agents/skills/authward-<package>/`
(pick one with `--agent`). `init` runs this for you unless you pass `--no-skills`. Nothing
runs at install time: the CLI only copies the files when you ask, keeps skills you already
have unless you pass `--overwrite`, and copies only plain Markdown files from the package.

## mcp

`npx @authward/cli mcp` runs a small MCP server that gives AI tools the docs of the Authward
packages you have installed, so answers match your versions rather than whatever the model
remembers. Add it to your tool's MCP settings:

```json
{
  "mcpServers": {
    "authward-docs": { "command": "npx", "args": ["@authward/cli", "mcp"] }
  }
}
```

It has three tools: `list_docs`, `search_docs` (words in, matching sections out) and
`read_doc` (one page, or one section of it). The server talks over stdio only: it opens no
port, makes no network requests, writes no files, and reads only the `skill` folders of the
`@authward/*` packages in your `package.json`, the same plain Markdown that `skills add`
copies. A page is read by its id from that list, so a request can't reach any other file.

## Finding your config

The CLI looks for `auth.ts` in the project root, then in `src/`, `lib/`, `src/lib/`,
`server/`, `src/server/` and `utils/`. Pass `--config path/to/auth.ts` to choose another.
The file must export the auth instance as `auth` or as the default export, or export
`authOptions` (the Workers setup that `init` writes).

**`generate`, `migrate`, `reseal` and `doctor` run this file**, so use them only in projects you trust.
They first read `.env.local`, `.env` and `.dev.vars` into the environment. A variable that is already set
wins.

The CLI runs the file in plain Node.js. It reads `paths` from your `tsconfig.json`, and stands in for
`server-only`, `$env/*`, `$app/environment`, `$lib`, `astro:env/server` and `cloudflare:workers`.
When the file doesn't load, the CLI names the missing package, the place of a syntax error or the
wrong Authward option. Other errors can hold a connection string, so it names only their type. Add
`--verbose` to see them in full.

## generate

Writes the schema for the adapter in your config:

| Adapter | Output file       | Next step                                  |
| ------- | ----------------- | ------------------------------------------ |
| Drizzle | `auth-schema.ts`  | `drizzle-kit generate` then `migrate`      |
| Prisma  | `auth.prisma`     | copy the models, then `prisma migrate dev` |
| Kysely  | `auth-schema.sql` | run it, or use `npx @authward/cli migrate` |

Options:

- `--adapter drizzle|prisma|sql` writes another format.
- `--provider` sets the database. By default it comes from the adapter. Each format has its own names:
  - Drizzle: `pg`, `mysql` or `sqlite`
  - Prisma: `postgresql`, `mysql`, `sqlite`, `sqlserver` or `cockroachdb`
  - SQL: `postgres`, `mysql`, `sqlite` or `mssql`
- `--output file` writes somewhere else.
- `--yes` overwrites an existing file without asking.

Before it replaces a file, `generate` lists what changes, and warns about new required columns
without a default, since adding those fails while the table has rows.

- `--check` writes nothing and exits with 1 when the file is out of date. Run it in CI after each
  upgrade. Formatting, and your own tables, relations and columns, don't count as differences.
- `--diff` (with `--adapter sql`) writes only what changed since the last SQL file, for tools that
  apply plain files, such as Wrangler or Supabase migrations. It reads and updates
  `authward-schema.json` next to the output, which a full `generate --adapter sql` creates. Commit
  that file.
- `--schema <name>` puts the tables in a PostgreSQL or SQL Server schema. With Kysely it is read
  from the adapter.
- For Prisma, keep the models in their own file with `--output prisma/schema/auth.prisma` and a
  multi-file schema, so you can write it again after an upgrade.

## migrate

Works with the Kysely adapter. It shows the SQL, asks before running it, and only creates
missing tables, columns, unique constraints and indexes. It never drops or changes existing ones, and
a run that failed can be run again. `--yes` skips the question, for CI. With another adapter, use
[`generate`](#generate) and your own migration tool.

## secret

Prints `AUTH_SECRET=` with 32 random bytes in base64url. Put it in your environment, not in
your code. `npx @authward/cli secret >> .env` adds only that line to the file.

## reseal

```bash
npx @authward/cli reseal --preview   # show what still depends on an old secret
npx @authward/cli reseal             # move it, after asking
```

Run it after you [rotate the secret](core.md#rotating-the-secret), with the same `AUTH_SECRET`,
`AUTH_PREVIOUS_SECRETS` and database as the app. It walks every encrypted column (two-factor
secrets, provider tokens, SSO and webhook secrets, JWT signing keys and the columns your own
plugins declare), moves values to the new secret and reports what is left. It is safe to run again
and while the app is serving.

It exits with 0 when no encrypted value needs an old secret any more, and with 1 when some do or
some can't be opened with any secret given. So `--preview` exits with 1 while there is something to
move. It also lists hashes that can't be moved, such as backup
codes and audit signatures. `--yes` skips the question. A file that exports only `authOptions`, as
on Workers, has no database here: call `auth.api.resealSecrets({ body: {} })` inside the app.

## doctor

Checks your setup for the mistakes that most often weaken an auth server, and exits with 1
when it finds a problem, so you can run it in CI before each deploy.

```bash
npx @authward/cli doctor               # exits with 1 on a problem
npx @authward/cli doctor --production  # exits with 1 on a warning too, and checks more
```

`--production` also reports storage in memory, a public URL that isn't https or is missing, and a minimum
password length under 15. It reads your local settings, so it can't tell whether the deployment has the
same ones: check its secrets, TLS, email delivery and database there.

The output looks like this, shortened:

```text
$ npx @authward/cli doctor
Checked /app/src/auth.ts

✗ The secret is written in your auth file, so it ends up in git. Read it from AUTH_SECRET instead.
! No baseURL. Set it, or AUTH_URL, in production so emailed links always point at your site.
✓ Cookie and CSRF settings use the safe defaults.
! `advanced.ipAddressHeaders` is empty. Behind a proxy or on a serverless host, visitors then share one rate limit on sign-in and have none elsewhere. Set it to the header your host puts the visitor's IP in. A Node server that visitors reach directly needs nothing.
✓ .env, .env.local kept out of git.

1 problem and 2 warnings.
```

`✗` is a problem, `!` a warning, `·` a note and `✓` a check that passed. It looks at:

| Check            | What it finds                                                                                      |
| ---------------- | -------------------------------------------------------------------------------------------------- |
| Secret           | A secret written in the file, one shorter than 32 random bytes, one in `previousSecrets`           |
| URLs             | A missing or http `baseURL`, http trusted origins                                                  |
| Cookies and CSRF | `disableCSRFCheck`, `useSecureCookies: false`, shared subdomain cookies, X-Forwarded-For           |
| Rate limits      | Limits turned off, or shared because no IP header is trusted, counters kept in one server's memory |
| Email            | Verification required with no sender, no password reset email                                      |
| Plugins          | `privacy` listed before `auditLog`, no audit log, no second factor                                 |
| `.env` files     | An `.env` or `.dev.vars` file that no `.gitignore` up to the repository root covers                |
| Schema           | What `migrate` would add (Kysely; read only), or what your Drizzle or Prisma schema lacks          |
| Versions         | Authward packages with a known security fix, or mixed versions                                     |

It never changes your database or files. With the Kysely adapter it connects to read the schema, then
closes the connection. With Drizzle or Prisma, pass `--output` when your schema file isn't in one of the
usual places.

## upgrade

`npx @authward/cli@latest upgrade` moves every `@authward/*` package in your `package.json` to the
version of the CLI you run, in one step. They are released together, and mixing versions is not
supported. `--preview` prints the commands without running them. It never goes back to an older
version, and leaves workspace and file links alone. Run `doctor` afterwards: it says whether the
new version needs a schema change.

## ui

Copies the source of the React screens into your project, so the markup is yours to change,
like shadcn/ui. It reads the copy of `@authward/react-ui` your project already installed,
so the code matches the version you use.

```bash
npx @authward/cli ui list                       # the screens you can copy
npx @authward/cli ui add sign-in sign-up        # copy two screens and what they need
npx @authward/cli ui add all --dir src/auth -y  # copy every screen, without asking
```

Each screen comes with the shared files it imports, such as `context.tsx` and
`primitives.tsx`, and each copied file starts with `'use client'` and a line naming the version
it came from. The screens still use `@authward/ui-core` for their behavior and wording.

Options:

- `--dir path` copies somewhere else. Default: `components/authward`. It must be inside
  your project.
- `--overwrite` replaces files that are already there. Without it, files you already have
  are kept, so running the command again never loses your changes.
- `--yes` copies without asking.

## Security

- **Trusted projects only for config execution.** `generate`, `migrate`, `reseal` and `doctor`
  execute your `auth.ts` file locally in Node.js — only run them in projects you trust.
- **Secret protection.** `init` writes `AUTH_SECRET` only to an env file already matched by
  `.gitignore` with mode `0600`, and refuses symlinks or paths outside the project root.
- **No install scripts or shell injection.** `@authward/*` packages ship zero `postinstall`
  scripts. `init`, `upgrade`, `skills add` and `ui add` validate every package name, screen name
  and destination path against fixed allowlists before writing or invoking your package manager.
- **Scoped read-only MCP server.** `npx @authward/cli mcp` communicates only over stdio, makes no
  network requests, writes no files and reads only Markdown files inside installed `@authward/*`
  package `skill/` directories.

## Related pages

- [Getting started](../getting-started.md): first app setup
- [Upgrading Authward](../guides/upgrading.md): `upgrade`, `generate --check`, `doctor` and `reseal`
- [Database adapters](adapters.md): Drizzle, Prisma, Kysely, MongoDB and D1
- [Prebuilt UI](ui.md#copy-the-screens-into-your-app): customizing screens copied with `ui add`
