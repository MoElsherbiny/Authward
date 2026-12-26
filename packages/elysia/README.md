# @authward/elysia

`@authward/elysia` connects Authward to an Elysia app on Bun or Node.js: it serves the auth routes,
adds the user and session to the context, and guards routes.

## Install

You need Elysia 1.4.24 or a later 1.x, on Bun or on Node.js 22.18 or later. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/elysia @authward/core
# or
npm install @authward/elysia @authward/core
```

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

```ts
// index.ts
import { Elysia } from 'elysia'
import { authHandler, requireSession, sessionResolver } from '@authward/elysia'
import { auth } from './auth'

const app = new Elysia()
  .all('/api/auth/*', authHandler(auth), { parse: 'none' })
  .resolve(sessionResolver(auth)) // adds user and session, null when signed out
  .get('/me', ({ user }) => user, { beforeHandle: requireSession() })

app.listen(3000)
```

`listen` works on Bun. On Node.js, Elysia needs its own Node.js adapter to listen. Keep
`{ parse: 'none' }`: Authward reads and checks the body itself.

## What's included

- `authHandler(auth)`: mounts all Authward endpoints on `/api/auth/*` (pass `{ parse: 'none' }` so
  Elysia leaves the request body for Authward).
- `sessionResolver(auth)`: resolves `user` and `session` onto Elysia's request context (`null` when
  signed out).
- `requireSession()`: `beforeHandle` guard returning `401` when no signed-in session is present.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Keep `{ parse: 'none' }` on `/api/auth/*` so Authward verifies raw request bodies and enforces
  `advanced.maxBodySize`.
- Configure `advanced.ipAddressHeaders` in `createAuth` behind a reverse proxy so rate limits apply
  per visitor.

## Documentation

- [Elysia](https://authward.buildwithsherbo.com/docs/integrations/elysia)
- [Elysia reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/integrations.md#elysia-authwardelysia)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
