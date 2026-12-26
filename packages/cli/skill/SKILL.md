---
name: authward-cli
description: "Command line tools: generate schemas, run migrations and create secrets. Use when running npx @authward/cli commands: init, generate, migrate, doctor, secret, reseal, upgrade, ui add, skills add or mcp."
---

# @authward/cli

`@authward/cli` is the command line tool for projects that use Authward: it sets up a project,
writes the database schema your options need, runs migrations and checks your setup for security
mistakes.

## Install

You need Node.js 22.18 or later. The CLI works with every database adapter of Authward; the versions
it is tested with are on the [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md).

```bash
pnpm add -D @authward/cli
# or
npm install -D @authward/cli
```

You can also run it without installing it, with `npx`.

## Quick start

Run this in an existing project. It asks which framework, database and sign-in methods you want,
shows its plan, and changes nothing until you say yes:

```bash
npx @authward/cli init
```

Then create the tables, with the command that fits your ORM:

```bash
npx @authward/cli generate      # Drizzle or Prisma: write the schema from your auth.ts
npx @authward/cli migrate       # Kysely: add the missing tables and columns
```

Check the result, and run the stricter check before you deploy:

```bash
npx @authward/cli doctor
npx @authward/cli doctor --production   # fails on warnings too
```

### Set up without questions

Every answer has a flag. `--preview` shows the plan and writes nothing:

```bash
npx @authward/cli init --mode quick --framework next --preview
npx @authward/cli init --mode production --framework hono --database postgres --orm drizzle --yes
```

`--mode quick` keeps accounts in memory, so they are gone after a restart. Choose sign-in methods
with `--methods password,google,github`, plugins with `--features two-factor,audit,passkey`, an
email sender with `--email resend`, and your host with `--host vercel`, so that rate limits know the
visitor's IP. `--yes` never edits code you already have.

## What's included

| Command      | What it does                                                                            |
| ------------ | --------------------------------------------------------------------------------------- |
| `init`       | Sets up Authward for your framework and database                                        |
| `generate`   | Writes a Drizzle schema, Prisma models or SQL, plugin tables included                   |
| `migrate`    | Shows the SQL, then adds missing tables, columns and indexes (Kysely)                   |
| `doctor`     | Checks your configuration for security mistakes                                         |
| `secret`     | Prints a new `AUTH_SECRET`                                                              |
| `reseal`     | Moves stored secrets to a new `AUTH_SECRET` during a rotation                           |
| `upgrade`    | Moves every Authward package to the newest version (`npx @authward/cli@latest upgrade`) |
| `ui add`     | Copies a React screen into your project, such as `ui add sign-in`                       |
| `skills add` | Adds the AI agent skills of your installed packages                                     |
| `mcp`        | Serves the docs of your installed packages to AI tools                                  |

- Always run `npx @authward/cli@latest upgrade` when upgrading so every `@authward/*` package moves
  together to the latest release.
- It finds `auth.ts` by itself, in `src/`, `lib/` and the usual places of each framework. Point it
  elsewhere with `--config`.
- `npx @authward/cli <command> --help` lists the options of a command.
- It loads your auth file, which runs that code. Use it only in projects you trust.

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

- references/cli.md
