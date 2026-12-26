# Hono and Cloudflare D1 starter

A Cloudflare Worker to begin your own from: Hono, Drizzle with a D1 database, confirmation links,
an audit log, and a `company` field of its own on the user. It runs on your machine
without a Cloudflare account.

## Run it

You need Node.js 22.18 or later and pnpm 10. Run every command from the root of this repository.

1. Install and build:

   ```sh
   pnpm install
   pnpm build
   ```

2. Copy `.dev.vars.example` to `.dev.vars` in `examples/hono-d1-app`. Print a secret
   and put it in the new file, as `AUTH_SECRET`:

   ```sh
   npx @authward/cli secret
   ```

3. Create the tables, then start the app:

   ```sh
   pnpm --dir examples/hono-d1-app db:migrate
   pnpm --dir examples/hono-d1-app dev
   ```

4. Open `http://localhost:8787/sign-in` and create an account, with a password of 15 characters or more.
5. Open the link the terminal prints in place of an email, then sign in. The home page greets you.

## Change the schema

After you add a plugin or a field in `src/auth.ts`, update the schema and add a migration:

```sh
pnpm --dir examples/hono-d1-app db:generate
```

Then run `db:migrate` again.

## Before you deploy

- Replace `printLink` with an email sender, such as one from
  [`@authward/email-templates`](../../packages/email-templates/README.md). It refuses to print links
  for any host but localhost.
- Create the database with `npx wrangler d1 create authward-hono-d1`, and put the id it prints in
  [`wrangler.jsonc`](wrangler.jsonc).
- `db:migrate` changes only the local database. Create the tables in the live one with
  `npx wrangler d1 migrations apply DB --remote`.
- Set the secret with `npx wrangler secret put AUTH_SECRET`, and `AUTH_URL` to your public `https`
  address.
- Then run the `deploy` script.

## Read the code

1. [`src/auth.ts`](src/auth.ts): the Authward options, and `getAuth(env)`, because a Worker gets its
   database with each request.
2. [`src/index.ts`](src/index.ts): serves the auth routes and protects `/`.
3. [`auth-schema.ts`](auth-schema.ts): the tables, written by `db:generate`.
4. [`wrangler.jsonc`](wrangler.jsonc): the Worker and its database.

## Related pages

- [Cloudflare Workers](https://authward.buildwithsherbo.com/docs/integrations/cloudflare-workers)
- [Cloudflare D1](https://authward.buildwithsherbo.com/docs/adapters/cloudflare-d1)
- [`@authward/drizzle`](../../packages/drizzle/README.md)
- [All examples](../README.md)
