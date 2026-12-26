# Next.js example

A Next.js App Router app with the prebuilt React screens for sign-in and account settings, passkeys and
two-factor, through `@authward/next` and `@authward/react-ui`.

## Run it

From the root of this repository, with Node.js 22.18 or later and pnpm 10:

```sh
pnpm install
pnpm build
pnpm --dir examples/next-app dev
```

Open `http://localhost:3000`. It sends you to `/auth/sign-in`, where you can make an account. Then `/`
greets you, and `/auth/account` has the account settings.

Accounts are kept in memory, so they are gone when the app stops. Set `AUTH_SECRET` to use a fixed
secret. On another port than 3000, set `AUTH_URL` to the app's address.

## Read the code

1. [`lib/auth.ts`](lib/auth.ts): the Authward options, with one shared instance for routes and pages.
2. [`app/api/auth/[...all]/route.ts`](app/api/auth/%5B...all%5D/route.ts): serves the auth routes.
3. [`app/page.tsx`](app/page.tsx): a protected page. It checks the session on the server.
4. [`proxy.ts`](proxy.ts): a quick check for the cookie, before the page runs.
5. [`app/auth/[[...path]]/page.tsx`](app/auth/%5B%5B...path%5D%5D/page.tsx): every sign-in and account
   page from one route.

## Related pages

- [Next.js](https://authward.buildwithsherbo.com/docs/integrations/nextjs)
- [Prebuilt UI](https://authward.buildwithsherbo.com/docs/ui/components)
- [`@authward/next`](../../packages/next/README.md)
- [Next.js and Drizzle starter, with a real database](../next-drizzle-app/README.md)
- [All examples](../README.md)
