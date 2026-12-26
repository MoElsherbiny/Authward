# Express and Prisma starter

An Express 5 app to begin your own from: Prisma 7 with a SQLite file, confirmation links, an audit
log, and a `company` field of its own on the user.

## Run it

You need Node.js 22.18 or later and pnpm 10. Run every command from the root of this repository.

1. Install and build:

   ```sh
   pnpm install
   pnpm build
   ```

2. Copy `.env.example` to `.env` in `examples/express-prisma-app`. Print a secret
   and put it in the new file, as `AUTH_SECRET`:

   ```sh
   npx @authward/cli secret
   ```

   `.env` also configures `DATABASE_URL` (defaults to `file:./prisma/dev.db`) and optional `AUTH_URL`
   (your public `https` origin in production). Set `PORT` to listen on another port than `3000`.

3. Create the tables, then start the app:

   ```sh
   pnpm --dir examples/express-prisma-app db:migrate
   pnpm --dir examples/express-prisma-app start
   ```

4. Open `http://localhost:3000/sign-in` and create an account, with a password of 15 characters or more.
5. Open the link the terminal prints in place of an email, then sign in. The home page greets you.

## Change the schema

After you add a plugin or a field in `src/auth.ts`, update the schema and add a migration:

```sh
pnpm --dir examples/express-prisma-app db:generate
```

This also applies the migration to your local database.

## Before you deploy

- Replace `printLink` with an email sender, such as one from
  [`@authward/email-templates`](../../packages/email-templates/README.md). It refuses to print links
  for any host but localhost.
- Set `AUTH_URL` to your public `https` address, and `AUTH_SECRET` to a secret made for production.
- Set `advanced.ipAddressHeaders` to the header your host puts the visitor's IP in, so that rate limits
  count each visitor.

## Read the code

1. [`src/auth.ts`](src/auth.ts): the Authward options and the database.
2. [`src/server.ts`](src/server.ts): serves the auth routes and protects `/`.
3. [`src/pages.ts`](src/pages.ts): the sign-in form and the home page.
4. [`prisma/auth.prisma`](prisma/auth.prisma): the auth models, written by `db:generate`.

## Related pages

- [Node.js and Express](https://authward.buildwithsherbo.com/docs/integrations/node)
- [Prisma](https://authward.buildwithsherbo.com/docs/adapters/prisma)
- [`@authward/prisma`](../../packages/prisma/README.md)
- [All examples](../README.md)
