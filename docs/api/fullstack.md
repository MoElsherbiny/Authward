# Full-stack frameworks

How to add Authward to SvelteKit, Astro, Nuxt, React Router, TanStack Start, SolidStart and Qwik City.
Each package mounts `auth.handler` on one catch-all route, reads the session on the server, and writes
the cookies of an `auth.api` call made inside a server action. The middleware of each one extends a
session in use and sends its new cookie. For Next.js, see
[Framework integrations](integrations.md#nextjs-authwardnext).

Every example imports `auth` from your own file, which exports the result of
[`createAuth`](core.md). `npx @authward/cli init` writes that file and the auth route for you. To do it by
hand, install the package in the heading next to `@authward/core`, such as
`npm install @authward/core @authward/sveltekit`.

For the browser, use the typed client from `@authward/client` with the entry for your UI library,
described in [Typed client](client.md).

When a visitor's form triggers an `auth.api` call, such as sign-in in a server action, pass
`rateLimit: true` with the request headers. Such calls
[skip the rate limits](integrations.md#sign-in-from-a-server-action) otherwise.

## Forms from other sites and servers

SvelteKit, Astro and Qwik City refuse form posts that don't come from your own pages, before
Authward sees them. Apple sign-in and SAML post a form from the provider's site, and OAuth token
requests come from servers that send no `Origin`. If you use one of those, turn the framework's
check off. Authward checks the origin of its own routes, but **your own form actions lose that
protection**, so check the origin in them or keep session cookies `SameSite=Lax`, the default.

| Framework | Setting                                                 |
| --------- | ------------------------------------------------------- |
| SvelteKit | `csrf: { trustedOrigins: ['*'] }`                       |
| Astro     | `security: { checkOrigin: false }`                      |
| Qwik City | `checkOrigin: false` in the options of `createQwikCity` |

For Apple or SAML alone on SvelteKit, list the provider's origin instead, such as
`https://appleid.apple.com`.

## SvelteKit (`@authward/sveltekit`)

```ts
// src/hooks.server.ts
import { building } from '$app/environment'
import { authHandle } from '@authward/sveltekit'
import { auth } from '$lib/server/auth'

export const handle = authHandle(auth, { building })
```

`authHandle` serves every route under `basePath` and, for every other request, sets
`event.locals.user` and `event.locals.session` (`null` when signed out). Pass `building` so
prerendering never reads a session, and `loadSession: false` to skip the read. To combine it
with other hooks, use `sequence` from `@sveltejs/kit/hooks`.

```ts
// src/app.d.ts
import type { AuthLocals } from '@authward/sveltekit'
import type { auth } from '$lib/server/auth'

declare global {
  namespace App {
    interface Locals extends AuthLocals<typeof auth.options> {}
  }
}
```

```ts
// src/routes/account/+page.server.ts
import { redirect } from '@sveltejs/kit'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) redirect(303, '/sign-in')
  return { user: locals.user }
}
```

In a form action, call `auth.api` with `asResponse: true` and pass the response to `forwardCookies`, so
SvelteKit's cookie store sets the session cookie:

```ts
// src/routes/sign-in/+page.server.ts
import { forwardCookies } from '@authward/sveltekit'
import { fail, redirect } from '@sveltejs/kit'
import { auth } from '$lib/server/auth'
import type { Actions } from './$types'

export const actions: Actions = {
  default: async ({ request, cookies }) => {
    const form = await request.formData()
    const response = await auth.api.signInEmail({
      body: { email: String(form.get('email')), password: String(form.get('password')) },
      headers: request.headers,
      rateLimit: true, // anybody can post to a form action
      asResponse: true,
    })
    if (!response.ok) {
      const { message } = await response.json() // safe to show, such as "The email or password is wrong."
      return fail(response.status, { message })
    }
    forwardCookies(cookies, response)
    redirect(303, '/account')
  },
}
```

The other frameworks on this page follow the same pattern with their own helper.

## Astro (`@authward/astro`)

```ts
// src/pages/api/auth/[...all].ts
import { astroHandler } from '@authward/astro'
import { auth } from '../../../lib/auth'

export const prerender = false
export const ALL = astroHandler(auth)
```

```ts
// src/middleware.ts
import { authMiddleware } from '@authward/astro'
import { auth } from './lib/auth'

export const onRequest = authMiddleware(auth)
```

The middleware sets `Astro.locals.user` and `Astro.locals.session` for on-demand pages. It
skips prerendered pages and the auth routes. Combine it with your own middleware through `sequence` from
`astro:middleware`. Type the locals in `src/env.d.ts`:

```ts
// src/env.d.ts
import type { AuthLocals } from '@authward/astro'
import type { auth } from './lib/auth'

declare global {
  namespace App {
    interface Locals extends AuthLocals<typeof auth.options> {}
  }
}
```

In an action or API route, `forwardCookies(context.cookies, response)` writes the cookies of an
`auth.api` call.

## Nuxt and Nitro (`@authward/nuxt`)

```ts
// server/api/auth/[...all].ts
import { nuxtHandler } from '@authward/nuxt'
import { auth } from '~~/server/utils/auth'

export default defineEventHandler(nuxtHandler(auth))
```

```ts
// server/middleware/auth.ts
import { authContext } from '@authward/nuxt'
import { auth } from '~~/server/utils/auth'

export default defineEventHandler(authContext(auth))
```

`authContext` sets `event.context.user` and `event.context.session` and answers nothing itself,
so the request carries on. Both work with h3 1 (Nuxt 3 and 4) and h3 2 (Nuxt 5), on Node.js and
on Web runtimes such as Cloudflare. On Node.js the request body is read only for the auth
routes; pass `nuxtHandler(auth, { trustProxy: true })` only behind a proxy you run, and
`maxBodySize` to change the limit from `advanced.maxBodySize`.
`getSession(auth, event)` reads the session in any server route, and
`forwardCookies(event, response)` copies the cookies of an `auth.api` call onto the response.

## React Router 7 and Remix (`@authward/react-router`)

```ts
// app/routes/api.auth.$.ts
import { authRoute } from '@authward/react-router'
import { auth } from '~/lib/auth.server'

export const { loader, action } = authRoute(auth)
```

```ts
// app/routes/account.tsx
import { requireSession } from '@authward/react-router'
import { auth } from '~/lib/auth.server'
import type { Route } from './+types/account'

export async function loader({ request }: Route.LoaderArgs) {
  const { user } = await requireSession(auth, request, { returnToParam: 'next' })
  return { user }
}
```

`requireSession` returns the session or throws a redirect to `/sign-in` (change it with
`redirectTo`, which must be a path on your site). `returnToParam` adds the page asked for, so
the sign-in page can pass it on as `callbackURL`. `getSession(auth, request)` reads the session
without redirecting.

Loaders can't set cookies on their own, so neither of these extends the session. Add the
middleware to the root route, which does, and puts the session in a context:

```ts
// app/root.tsx
import { createContext } from 'react-router'
import { type ServerSession, sessionMiddleware } from '@authward/react-router'
import { auth } from '~/lib/auth.server'

export const sessionContext = createContext<ServerSession<typeof auth.options>>(null)
export const middleware = [sessionMiddleware(auth, sessionContext)]
// In a loader: const session = context.get(sessionContext)
```

React Router 7 runs middleware only with `future: { v8_middleware: true }` in
`react-router.config.ts`. Version 8 always does.

Without middleware, `loadSession(auth, request)` gives `{ session, headers }`. Return the headers with
`data(value, { headers })`, and export a `headers` function from the page's route, or React Router drops
them. In an action, return `redirect('/account', { headers: cookieHeaders(response) })`
after an `auth.api` call made with `asResponse: true`.

## TanStack Start (`@authward/tanstack-start`)

```ts
// src/routes/api/auth/$.ts
import { createFileRoute } from '@tanstack/react-router'
import { authHandlers } from '@authward/tanstack-start'
import { auth } from '../../../lib/auth'

export const Route = createFileRoute('/api/auth/$')({
  server: { handlers: authHandlers(auth) },
})
```

```ts
// src/lib/auth-middleware.ts
import { createMiddleware } from '@tanstack/react-start'
import { authContext } from '@authward/tanstack-start'
import { auth } from './auth'

export const authMiddleware = createMiddleware().server(authContext(auth))
```

Add it to `requestMiddleware` in `createStart` so it runs for every request. Server functions
then get `context.user` and `context.session`. Without it, `getSession(auth, getRequest())` reads
the session but does not extend it. After an `auth.api` call made with `asResponse: true`, send its
cookies in one call, because a second call with the same name replaces the first:
`setResponseHeader('set-cookie', cookieHeaders(response).getSetCookie())`.

## SolidStart (`@authward/solid-start`)

```ts
// src/routes/api/auth/[...auth].ts
import { authHandlers } from '@authward/solid-start'
import { auth } from '~/lib/auth'

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = authHandlers(auth)
```

```ts
// src/middleware.ts
import { createMiddleware } from '@solidjs/start/middleware'
import { authMiddleware } from '@authward/solid-start'
import { auth } from '~/lib/auth'

export default createMiddleware(authMiddleware(auth))
```

Name the file in `vite.config.ts`, with `solidStart({ middleware: 'src/middleware.ts' })`. The
middleware sets `event.locals.user` and `event.locals.session`; add `AuthLocals<typeof
auth.options>` to `RequestEventLocals`. In a `"use server"` function,
`forwardCookies(getRequestEvent(), response)` writes the cookies of an `auth.api` call.

## Qwik City (`@authward/qwik`)

```ts
// src/routes/api/auth/[...auth]/index.ts
import { authEndpoint } from '@authward/qwik'
import { auth } from '~/lib/auth'

export const onRequest = authEndpoint(auth)
```

```ts
// src/routes/plugin@auth.ts
import { authPlugin } from '@authward/qwik'
import { auth } from '~/lib/auth'

export const onRequest = authPlugin(auth)
```

```ts
// src/routes/account/index.tsx
import { routeLoader$ } from '@builder.io/qwik-city'
import { sessionFrom } from '@authward/qwik'

export const useUser = routeLoader$((event) => {
  const data = sessionFrom<typeof auth.options>(event)
  if (!data) throw event.redirect(302, '/sign-in')
  return data.user
})
```

In a `routeAction$`, `forwardCookies(event.cookie, response)` writes the cookies of an
`auth.api` call.

## Security notes

- Locals and context are set on the server for each request and are never read from the
  browser. A forged or expired cookie gives `null`, not an error.
- `requireSession` refuses a `redirectTo` that a browser could read as another site, and the
  return path it adds always starts with a single `/`.
- Route guards in pages decide what renders. Server routes that read or change data still
  check `locals.user` or call `getSession`.
- `forwardCookies` keeps every attribute of the server's cookies (`HttpOnly`, `Secure`,
  `SameSite`, `Max-Age`), and gives a cookie with no path the path `/`.

## Related pages

- [Framework integrations](integrations.md): Next.js, Node.js, Express, Fastify, NestJS, Hono, Koa, Elysia and AdonisJS
- [Typed client](client.md#server-rendering): hydrating server-rendered sessions
- [Deployment and reverse proxies](../guides/deployment-and-proxies.md): `baseURL`, cookies and IP headers
- [Unlisted Fetch frameworks](../guides/other-frameworks.md): integrating any Web-standard framework
