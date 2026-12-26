# @authward/react-router

`@authward/react-router` connects Authward to a React Router or Remix app: it serves the auth
routes, reads the session in loaders, redirects signed-out visitors, and sets cookies from actions.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). You also need
React Router 7.9 or later, or 8. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/react-router @authward/core
# or
npm install @authward/react-router @authward/core
```

## Quick start

`~/lib/auth.server` is the file that exports `auth`, your Authward instance. If you don't have one
yet, start with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Serve the auth routes:

```ts
// app/routes/api.auth.$.ts
import { authRoute } from '@authward/react-router'
import { auth } from '~/lib/auth.server'

export const { loader, action } = authRoute(auth)
```

2. Ask for a session in each protected loader. Signed-out visitors go to `/sign-in`:

```ts
// app/routes/account.tsx
import { requireSession } from '@authward/react-router'
import { auth } from '~/lib/auth.server'

export async function loader({ request }: { request: Request }) {
  const { user } = await requireSession(auth, request, { returnToParam: 'next' })
  return { user }
}
```

3. Loaders can't set cookies, so add the middleware to the root route. It extends the session of an
   active user:

```ts
// app/root.tsx
import { createContext } from 'react-router'
import { type ServerSession, sessionMiddleware } from '@authward/react-router'
import { auth } from '~/lib/auth.server'

export const sessionContext = createContext<ServerSession<typeof auth.options>>(null)
export const middleware = [sessionMiddleware(auth, sessionContext)]
```

React Router 7 runs middleware only with `future: { v8_middleware: true }` in
`react-router.config.ts`.

## What's included

- `authRoute(auth)`: exports `loader` and `action` handlers for a single catch-all resource route.
- `requireSession(auth, request, options)`: returns `{ user, session }` or throws a safe same-origin
  redirect to `/sign-in` (customizable via `redirectTo` and `returnToParam`).
- `sessionMiddleware(auth, context)`: middleware for the root route: puts the session in a context,
  extends it and sends its new cookie.
- `loadSession(auth, request)`: `{ session, headers }` for a loader without middleware.
- `getSession(auth, request)`: reads the current session without redirecting (`null` when signed
  out).
- `cookieHeaders(response)`: extracts `Set-Cookie` headers from an `auth.api` call
  (`asResponse: true`) to attach to a loader/action `Response` or `redirect(...)`.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Set `advanced.ipAddressHeaders` in `createAuth` to the header your hosting platform sets so rate
  limits apply per visitor.

## Documentation

- [React Router and Remix](https://authward.buildwithsherbo.com/docs/integrations/react-router)
- [React Router reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/fullstack.md#react-router-7-and-remix-authwardreact-router)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
