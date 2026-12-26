# Vue example

A Vue app on Vite with the prebuilt Vue screens, served by an Express server, through
`@authward/vue-ui` and `@authward/node`.

## Run it

From the root of this repository, with Node.js 22.18 or later and pnpm 10:

```sh
pnpm install
pnpm build
pnpm --dir examples/vue-app build
pnpm --dir examples/vue-app start
```

Open `http://localhost:3000/sign-up` and make an account. Then `/` greets you, with an account menu.

For live reloading, keep `start` running, run `pnpm --dir examples/vue-app dev` in a second terminal,
and open `http://localhost:5173`. Vite sends the auth requests on to the server on port 3000.

Accounts are kept in memory, so they are gone when the server stops. The app has no email sender, so
`/forgot-password` shows the screen but no link arrives.

## Environment variables

All three variables are optional locally and read in [`src/auth.ts`](src/auth.ts):

- `AUTH_SECRET`: signing secret for sessions and cookies. When unset, a random secret is generated
  on each start (so sessions end on restart).
- `AUTH_URL`: public base URL of the server. Defaults to `http://localhost:<PORT>`.
- `PORT`: port the Express server listens on. Defaults to `3000`.

## Read the code

1. [`src/App.vue`](src/App.vue): which screen each path shows, and the signed-in home page.
2. [`src/auth-client.ts`](src/auth-client.ts): the typed client.
3. [`src/auth.ts`](src/auth.ts): the Authward options.
4. [`src/server.ts`](src/server.ts): serves the auth routes and the built app.

## Related pages

- [Prebuilt UI](https://authward.buildwithsherbo.com/docs/ui/components)
- [`@authward/vue-ui`](../../packages/vue-ui/README.md)
- [UI reference for Vue](../../docs/api/ui.md#vue)
- [All examples](../README.md)
