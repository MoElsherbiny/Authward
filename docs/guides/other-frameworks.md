# Unlisted Fetch frameworks

> **Looking for a first-party integration?** Authward ships dedicated packages for
> **SvelteKit, Astro, Nuxt/Nitro, React Router 7/Remix, TanStack Start, SolidStart, and Qwik**
> (see [Full-stack frameworks](../api/fullstack.md)), **Angular** (see
> [Angular](../api/angular.md)), and **Next.js, Node/Express, Fastify, NestJS, Hono, Koa,
> Elysia, and AdonisJS** (see [Framework integrations](../api/integrations.md)).

Any other framework or runtime that hands you a Web standard `Request` and accepts a `Response`
can serve Authward directly through `auth.handler` with no extra integration package.

## Serving `auth.handler`

Mount `auth.handler` on your auth base path (default `/api/auth/*`), for every method. SCIM uses
PUT, PATCH and DELETE.

```ts
import { addSessionCookies, readSession } from '@authward/core'

// Generic Fetch server (Bun.serve, Deno.serve, Cloudflare Workers, custom meta-frameworks)
export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname.startsWith('/api/auth/')) {
      return auth.handler(request)
    }
    const { data, cookies } = await readSession(auth, request.headers)
    const response = data
      ? new Response(`Hello ${data.user.name}`)
      : Response.redirect(new URL('/sign-in', url), 302)
    return addSessionCookies(response, cookies)
  },
}
```

`readSession` extends a session in use, so its cookies have to reach the browser.
`addSessionCookies` adds them, unless the page already set that cookie itself.

To check it, open `/api/auth/ok` in the browser. It answers `{ "ok": true }`.

## Forwarding cookies from server actions

When calling `auth.api` inside a custom server action or loader, pass `asResponse: true` and
forward every `Set-Cookie` header (note that a single response may set multiple cookies, so use
`headers.getSetCookie()` rather than `headers.get('set-cookie')`):

```ts
const response = await auth.api.signInEmail({
  body: { email, password },
  headers: request.headers,
  rateLimit: true, // anybody can post to a server action
  asResponse: true,
})
const outHeaders = new Headers()
for (const cookie of response.headers.getSetCookie()) {
  outHeaders.append('set-cookie', cookie)
}
```

## Browser client without a UI framework binding

The plain client entry `@authward/client` has zero framework dependencies. Subscribe to
`authClient.$session.subscribe(listener)` to bridge session state into any custom reactive store
or plain DOM app.

## Testing a custom integration

Every first-party framework package runs `runIntegrationSuite` from `@authward/test-utils`,
and custom integrations should too. It verifies sign-up, sign-in, cookie flags (`HttpOnly`,
`SameSite=Lax`, multiple `Set-Cookie` preservation), OAuth query-string forwarding,
`x-forwarded-proto` handling, every body type and method, session renewal, cross-site POST
rejection, protected routes, and sign-out. Add `suitePlugin()` to the app's plugins. See
[docs/TESTING.md](../TESTING.md) and
[`packages/test-utils/README.md`](../../packages/test-utils/README.md).
