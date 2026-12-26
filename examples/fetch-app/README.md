# Web-standard example

One `fetch` function with sign-up, sign-in and a protected page that runs unchanged on Node.js, Bun and
Deno. Read it when your framework has no Authward integration.

## Run it

From the root of this repository, with Node.js 22.18 or later and pnpm 10:

```sh
pnpm install
pnpm build
pnpm --dir examples/fetch-app start
```

With Bun or Deno installed, serve the same app with one of these instead:

```sh
pnpm --dir examples/fetch-app start:bun
pnpm --dir examples/fetch-app start:deno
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

## Check a runtime

`flow.ts` tests a whole account's life over HTTP, with a SQLite file as the database: migration,
sign-up, sign-out, a wrong password and sign-in. It exits with 1 when a step fails.

```sh
pnpm --dir examples/fetch-app flow
```

To run it on Bun or Deno, go to `examples/fetch-app`:

```sh
bun src/flow.ts
deno run --allow-net --allow-env --allow-read --allow-write src/flow.ts
```

## Read the code

1. [`src/app.ts`](src/app.ts): the whole app, with no Node.js, Bun or Deno APIs.
2. [`src/node.ts`](src/node.ts), [`src/bun.ts`](src/bun.ts) and [`src/deno.ts`](src/deno.ts): serve it on each
   runtime.
3. [`src/flow.ts`](src/flow.ts): the test above.

## Related pages

- [Bun, Deno and edge](https://authward.buildwithsherbo.com/docs/integrations/runtimes)
- [Runtimes, and what is tested on each](../../docs/api/runtimes.md)
- [Other frameworks](../../docs/guides/other-frameworks.md)
- [All examples](../README.md)
