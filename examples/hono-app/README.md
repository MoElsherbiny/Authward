# Hono example

A Hono app on Node.js with sign-up, sign-in, one protected page and the admin dashboard, through
`@authward/hono` and `@authward/dashboard`.

## Run it

From the root of this repository, with Node.js 22.18 or later and pnpm 10:

```sh
pnpm install
pnpm build
pnpm --dir examples/hono-app start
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

## Open the admin dashboard

The `demo` script starts the app with `--demo`, seeding an admin, eight users, an organization, an
API key and a banned user. It prints the admin's password once:

```sh
pnpm --dir examples/hono-app demo
```

You can also trigger seeding via environment variables instead of `--demo`:

- `SEED_DEMO=1`: seeds the same demo data when running `start`.
- `DEMO_ADMIN_PASSWORD`: sets a fixed password for `admin@example.com` (and the seeded demo users)
  instead of generating and printing a random one.

The dashboard asks for a second factor, and this app has no screens to turn one on. Do it from the
browser console:

1. Open `http://localhost:3000/sign-in`, then the console of the developer tools.
2. Sign in and start two-factor, with the password the terminal printed:

   ```js
   const password = 'paste the password here'
   const post = (path, body) =>
     fetch('/api/auth/' + path, {
       method: 'POST',
       headers: { 'content-type': 'application/json' },
       body: JSON.stringify(body),
     }).then((response) => response.json())

   await post('sign-in/email', { email: 'admin@example.com', password })
   const { totpURI } = await post('two-factor/enable', { password })
   new URL(totpURI).searchParams.get('secret')
   ```

3. Add the key it shows to an authenticator app, then confirm with the code the app gives you:

   ```js
   await post('two-factor/confirm', { code: '123456' })
   ```

4. Open `http://localhost:3000/auth-admin` and enter the next code.

## Read the code

1. [`src/auth.ts`](src/auth.ts): the Authward options with five plugins, and the dashboard.
2. [`src/server.ts`](src/server.ts): serves the auth routes and the dashboard, and protects `/`.
3. [`src/seed.ts`](src/seed.ts): makes the demo data through `auth.api`.

## Related pages

- [Hono](https://authward.buildwithsherbo.com/docs/integrations/hono)
- [Admin dashboard](https://authward.buildwithsherbo.com/docs/plugins/dashboard)
- [`@authward/hono`](../../packages/hono/README.md)
- [Hono and D1 starter, with a real database](../hono-d1-app/README.md)
- [All examples](../README.md)
