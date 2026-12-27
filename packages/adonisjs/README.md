# @authward/adonisjs

`@authward/adonisjs` connects Authward to an AdonisJS app: it serves the auth routes, puts the user
and session on `ctx.authward`, and guards routes.

## Install

You need Node.js 22.18 or later and AdonisJS 6 (6.2 or later) or 7. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

AdonisJS 7 needs Node.js 24. On Node.js 22 you get AdonisJS 6, which has [open security
advisories](https://github.com/advisories/GHSA-6qvv-pj99-48qm) that are fixed only in version 7, so
use Node.js 24 where you can.

```bash
pnpm add @authward/adonisjs @authward/core
# or
npm install @authward/adonisjs @authward/core
```

## Quick start

`#services/auth` is the file that exports `auth`, your Authward instance. If you don't have one yet,
start with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

```ts
// start/routes.ts
import router from '@adonisjs/core/services/router'
import { authHandler, requireSession, sessionMiddleware } from '@authward/adonisjs'
import { auth } from '#services/auth'

router.any('/api/auth/*', authHandler(auth))

router.get('/me', ({ authward }) => authward?.user).use([sessionMiddleware(auth), requireSession()])
```

## What's included

- `authHandler(auth)`: serves every Authward route, with or without the Adonis body parser enabled.
- `sessionMiddleware(auth)`: reads the current session once per request and populates `ctx.authward`
  (`null` values when signed out).
- `requireSession()`: returns `401` unless `sessionMiddleware` found a signed-in user.
- Respects AdonisJS's own `trustProxy` configuration when resolving the request URL and protocol.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Enable AdonisJS's `trustProxy` only behind a reverse proxy you control.
- Configure `advanced.ipAddressHeaders` in `createAuth` to the header your proxy sets so rate limits
  apply per visitor rather than per proxy.

## Documentation

- [AdonisJS](https://authward.buildwithsherbo.com/docs/integrations/adonisjs)
- [AdonisJS reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/integrations.md#adonisjs-authwardadonisjs)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
