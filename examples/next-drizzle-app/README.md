# Next.js and Drizzle starter

A Next.js App Router app to begin your own from: Drizzle with a SQLite file or Turso, confirmation
links, an audit log, and a `company` field of its own on the user.

## Run it

You need Node.js 22.18 or later and pnpm 10. Run every command from the root of this repository.

1. Install and build:

   ```sh
   pnpm install
   pnpm build
   ```

2. Copy `.env.example` to `.env.local` in `examples/next-drizzle-app`. Print a secret
   and put it in the new file, as `AUTH_SECRET`:

   ```sh
   npx @authward/cli secret
   ```

3. Create the tables, then start the app:

   ```sh
   pnpm --dir examples/next-drizzle-app db:migrate
   pnpm --dir examples/next-drizzle-app dev
   ```

4. Open `http://localhost:3000/sign-in` and create an account, with a password of 15 characters or more.
5. Open the link the terminal prints in place of an email, then sign in. The home page greets you.

## Change the schema

After you add a plugin or a field in `lib/auth.ts`, update the schema and add a migration:

```sh
pnpm --dir examples/next-drizzle-app db:generate
```

Then run `db:migrate` again.

## Before you deploy

- Replace `printLink` with an email sender, such as one from
  [`@authward/email-templates`](../../packages/email-templates/README.md). It refuses to print links
  for any host but localhost.
- Set `AUTH_URL` to your public `https` address, and `AUTH_SECRET` to a secret made for production.
- Set `advanced.ipAddressHeaders` to the header your host puts the visitor's IP in, so that rate limits
  count each visitor.
- For Turso, set `DATABASE_URL` to the database URL and `DATABASE_AUTH_TOKEN` to its token.

## Read the code

1. [`lib/auth.ts`](lib/auth.ts): the Authward options and the database.
2. [`app/api/auth/[...all]/route.ts`](app/api/auth/%5B...all%5D/route.ts): serves the auth routes.
3. [`app/page.tsx`](app/page.tsx): a protected page.
4. [`app/sign-in/sign-in-form.tsx`](app/sign-in/sign-in-form.tsx): a form on the typed client.
5. [`auth-schema.ts`](auth-schema.ts): the tables, written by `db:generate`.

## Related pages

- [Next.js](https://authward.buildwithsherbo.com/docs/integrations/nextjs)
- [Drizzle](https://authward.buildwithsherbo.com/docs/adapters/drizzle-postgres)
- [`@authward/drizzle`](../../packages/drizzle/README.md)
- [All examples](../README.md)
