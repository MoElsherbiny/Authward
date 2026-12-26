# @authward/solid-start

`@authward/solid-start` connects Authward to a SolidStart app: it serves the auth routes, puts the
user and session in `event.locals`, and forwards cookies from server functions.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need
SolidStart 2. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/solid-start @authward/core
# or
npm install @authward/solid-start @authward/core
```

## Quick start

`~/lib/auth` is the file that exports `auth`, your Authward instance. If you don't have one yet,
start with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Serve the auth routes:

```ts
// src/routes/api/auth/[...auth].ts
import { authHandlers } from '@authward/solid-start'
import { auth } from '~/lib/auth'

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = authHandlers(auth)
```

2. Read the session for every request:

```ts
// src/middleware.ts
import { createMiddleware } from '@solidjs/start/middleware'
import { authMiddleware } from '@authward/solid-start'
import { auth } from '~/lib/auth'

export default createMiddleware(authMiddleware(auth))
```

Server code then reads `event.locals.user` and `event.locals.session`. Both are `null` when signed
out.

## What's included

- `authHandlers(auth)`: exports a handler for every method for `src/routes/api/auth/[...auth].ts`.
- `authMiddleware(auth)`: hooks for `createMiddleware` that extend a session in use and set
  `event.locals.user` and `event.locals.session` (`null` when signed out).
- `AuthLocals<typeof auth.options>`: TypeScript interface to extend `RequestEventLocals`.
- `getSession(auth, request, event)`: reads the current session on demand in any server function or
  route.
- `forwardCookies(getRequestEvent(), response)`: writes `Set-Cookie` headers from `auth.api` calls
  (`asResponse: true`) inside `"use server"` functions.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Set `advanced.ipAddressHeaders` in `createAuth` to the header your hosting platform sets so rate
  limits apply per visitor.

## Documentation

- [SolidStart](https://authward.buildwithsherbo.com/docs/integrations/solid-start)
- [SolidStart reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/fullstack.md#solidstart-authwardsolid-start)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
