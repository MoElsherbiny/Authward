# Express example

A small Express 5 app with sign-up, sign-in and one protected page, through `@authward/node`.

## Run it

From the root of this repository, with Node.js 22.18 or later and pnpm 10:

```sh
pnpm install
pnpm build
pnpm --dir examples/express-app start
```

Accounts are kept in memory, so they are gone when the app stops. Set `AUTH_SECRET` to use a fixed
secret, and `PORT` for another port than 3000.

## Try it

`/sign-in` is only a heading, because the tests call the API directly. Make an account from a second
terminal (on Windows, use Git Bash):

```sh
curl -c /tmp/ada.txt http://localhost:3000/api/auth/sign-up/email \
  -H 'content-type: application/json' \
  -d '{"name":"Ada","email":"ada@example.com","password":"correct horse battery"}'

curl -b /tmp/ada.txt http://localhost:3000/   # <h1>Hello Ada</h1>
```

Without the cookie, `/` redirects to `/sign-in`.

## Read the code

1. [`src/auth.ts`](src/auth.ts): the Authward options, and the `greeting` function that reads the
   session.
2. [`src/server.ts`](src/server.ts): mounts the auth routes before the other middleware, and
   protects `/`.

## Related pages

- [Node.js and Express](https://authward.buildwithsherbo.com/docs/integrations/node)
- [`@authward/node`](../../packages/node/README.md)
- [Express and Prisma starter, with a real database](../express-prisma-app/README.md)
- [All examples](../README.md)
