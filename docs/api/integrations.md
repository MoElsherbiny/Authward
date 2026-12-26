# Framework integrations

How to serve Authward from your server framework and read the session in your own routes. Every
integration mounts the same Web-standard handler, `auth.handler`, and reads the session with
`auth.api.getSession`. They differ only in how they connect to the framework.

- **Before you start:** create `auth` with [`createAuth`](core.md) and a
  [database adapter](adapters.md), or let `npx @authward/cli init` write the files.
- **Install** the package named in each heading next to `@authward/core`, such as
  `npm install @authward/core @authward/next`. [Compatibility](../reference/compatibility.md) has the
  versions of each framework that work.
- **Mount every method**, not only GET and POST: SCIM uses PUT, PATCH and DELETE.
- **SvelteKit, Astro, Nuxt, React Router, TanStack Start, SolidStart and Qwik** are in
  [Full-stack frameworks](fullstack.md). For any other framework, see
  [Unlisted Fetch frameworks](../guides/other-frameworks.md).

The browser side is the [typed client](client.md), whatever the server.

## Reading the session on your server

A session in use is extended once a day by default, and the browser has to get the new cookie or
it signs the user out on the old date. So a server read only extends the session when the cookie
can be sent:

| How you read it                                         | Extends the session                   |
| ------------------------------------------------------- | ------------------------------------- |
| The session middleware or helper of an integration      | Yes, and sends the cookie             |
| `auth.api.getSession({ headers })`                      | No                                    |
| `auth.api.getSession({ headers, returnHeaders: true })` | Yes. Send `headers.getSetCookie()` on |
| `getSession` in a Next.js Server Component              | No, it can't set cookies              |

`returnHeaders: true` works on every `auth.api` call and gives `{ data, headers }`.
`asResponse: true` gives the whole HTTP response. Without either, cookies the call sets are lost.

## Sign-in from a server action

`auth.api` calls skip the rate limits, since most run on trusted code. A server action or form
action is different: anybody can post to it. **Pass `rateLimit: true` there**, together with the
request headers, and the call counts against the same per-IP limits as the HTTP route:

```ts
const response = await auth.api.signInEmail({
  body,
  headers: request.headers,
  rateLimit: true,
  asResponse: true,
})
```

Over the limit it throws `TOO_MANY_REQUESTS`, or answers 429 with `asResponse`.

## Next.js (`@authward/next`)

Serve the auth routes from one catch-all route:

```ts
// app/api/auth/[...all]/route.ts
import { toNextJsHandler } from '@authward/next'
import { auth } from '@/lib/auth'

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = toNextJsHandler(auth)
```

Read the session in a Server Component:

```tsx
// app/account/page.tsx
import { getSession } from '@authward/next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'

export default async function AccountPage() {
  const session = await getSession(auth, await headers())
  if (!session) redirect('/sign-in')
  return <p>Signed in as {session.user.email}</p>
}
```

Sign in from a Server Action. `withCookies` copies the `Set-Cookie` headers into Next's cookie store, and
hands you the options that keep the rate limits on:

```ts
// app/sign-in/actions.ts
'use server'

import { withCookies } from '@authward/next'
import { cookies, headers } from 'next/headers'
import { auth } from '@/lib/auth'

export async function signIn(form: FormData) {
  const body = { email: String(form.get('email')), password: String(form.get('password')) }
  const incoming = await headers()
  // Throws an AuthwardError, such as INVALID_EMAIL_OR_PASSWORD, when the sign-in fails.
  await withCookies(await cookies(), (options) =>
    auth.api.signInEmail({ body, headers: incoming, ...options }),
  )
}
```

A Server Component can't set cookies, so reading the session there never extends it. The client's
`useSession` does that when the page loads. If your app never calls it, extend the session in the
proxy:

```ts
// proxy.ts
import { extendSession } from '@authward/next'
import { type NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'

export const proxy = (request: NextRequest) => extendSession(auth, request, NextResponse.next())
```

In a Server Action or a route handler, pass the cookie store as well, and the session is extended there:
`getSession(auth, await headers(), await cookies())`.

`getSessionCookie(request)` in `proxy.ts` (or `middleware.ts`) is a quick check that a
session cookie exists. It does not prove the session is valid, so pages still call
`getSession`.

## Node.js and Express (`@authward/node`)

```ts
import { getSession, toNodeHandler } from '@authward/node'
import express from 'express'
import { auth } from './auth'

const app = express()
app.all('/api/auth/*splat', toNodeHandler(auth)) // Express 4: '/api/auth/*'

app.get('/me', async (req, res) => {
  const session = await getSession(auth, req, res) // extends the session and sets its cookie
  if (!session) return res.status(401).end()
  return res.json(session.user)
})

app.listen(3000)
```

With plain `node:http`, pass the same handler to `createServer(toNodeHandler(auth))`.

The handler works before or after `express.json()` and `express.urlencoded()`: a parsed body is
written back in the format it came in. It keeps every `Set-Cookie` header, also the ones earlier
middleware set, and works on HTTP/2. The body limit is `advanced.maxBodySize`, or `maxBodySize`
in the handler's options.
Pass `{ trustProxy: true }` only behind a proxy you control, so `X-Forwarded-Proto` is read.

## Fastify (`@authward/fastify`)

```ts
import { authwardFastify, getSession } from '@authward/fastify'
import Fastify from 'fastify'
import { auth } from './auth'

const app = Fastify()
await app.register(authwardFastify, { auth }) // under basePath of the auth options

app.get('/me', async (request, reply) => {
  const session = await getSession(auth, request, reply)
  return session?.user ?? reply.code(401).send()
})

await app.listen({ port: 3000 })
```

The plugin reads bodies itself, so Apple sign-in, SAML, OAuth token and SCIM requests work without
`@fastify/formbody`. The parsers of your own routes stay as they are.

## NestJS (`@authward/nestjs`)

```ts
import { AuthwardModule, CurrentUser, Public, SessionGuard } from '@authward/nestjs'
import { Controller, Get, Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { auth } from './auth'

@Controller()
export class MeController {
  @Get('me')
  me(@CurrentUser() user: typeof auth.$Infer.User) {
    return user
  }

  @Public() // open to everybody; @CurrentUser() gives null when signed out
  @Get('health')
  health() {
    return 'ok'
  }
}

@Module({
  imports: [AuthwardModule.forRoot({ auth })],
  controllers: [MeController],
  providers: [{ provide: APP_GUARD, useClass: SessionGuard }], // every route needs a session
})
export class AppModule {}
```

Use `@UseGuards(SessionGuard)` to guard single routes instead. To build the instance from other
providers, use `forRootAsync`:

```ts
AuthwardModule.forRootAsync({
  imports: [DatabaseModule],
  inject: [Database],
  useFactory: (db: Database) => ({ auth: makeAuth(db) }),
})
```

- It works on Express and Fastify.
- The auth routes stay at `basePath`, such as `/api/auth`, whatever `setGlobalPrefix` adds to your
  controllers.
- The guard also reads the session for GraphQL resolvers, from `req` in the GraphQL context, and
  for Socket.IO gateways, from the opening request. Calls that carry no request are refused.
- The instance can be injected with the `AUTHWARD` token, and `createSessionGuard(auth)` makes a
  guard without dependency injection.

## Hono (`@authward/hono`)

```ts
import { Hono } from 'hono'
import { authHandler, type AuthVariables, requireSession, sessionMiddleware } from '@authward/hono'
import { auth } from './auth'

const app = new Hono<{ Variables: AuthVariables }>()
app.all('/api/auth/*', authHandler(auth))
app.use('*', sessionMiddleware(auth)) // c.get('user'), c.get('session')
app.get('/me', requireSession(), (c) => c.json(c.get('user')))
```

Hono runs on Node.js, Bun, Deno and Cloudflare Workers. For D1, KV and Durable Objects on
Workers, see [Cloudflare Workers](workers.md).

## Koa (`@authward/koa`)

```ts
import Koa from 'koa'
import { type AuthState, authMiddleware, requireSession, sessionMiddleware } from '@authward/koa'

const app = new Koa<AuthState>()
app.use(authMiddleware(auth)) // serves /api/auth/*, passes other paths on
app.use(sessionMiddleware(auth)) // ctx.state.user, ctx.state.session

// `router` is your own, such as one from @koa/router
router.get('/me', requireSession(), (ctx) => {
  ctx.body = ctx.state.user
})
```

`authMiddleware` takes `{ basePath, trustProxy, maxBodySize }`. It works after a body parser, and
`trustProxy` follows Koa's `app.proxy` unless you set it.

## Elysia (`@authward/elysia`)

```ts
import { Elysia } from 'elysia'
import type { Session, User } from '@authward/core'
import { authHandler, requireSession, sessionResolver } from '@authward/elysia'

const app = new Elysia()
  .all('/api/auth/*', authHandler(auth), { parse: 'none' })
  .resolve(sessionResolver<User, Session>(auth)) // adds user and session
  .get('/me', ({ user }) => user, { beforeHandle: requireSession() })
```

Keep `{ parse: 'none' }` on the auth route, so Authward reads and checks the body itself.

## AdonisJS (`@authward/adonisjs`)

```ts
// start/routes.ts
import { authHandler, requireSession, sessionMiddleware } from '@authward/adonisjs'
import router from '@adonisjs/core/services/router'

router.any('/api/auth/*', authHandler(auth))
router.get('/me', ({ authward }) => authward?.user).use([sessionMiddleware(auth), requireSession()])
```

The URL and protocol come from Adonis, so its `trustProxy` setting applies. It works with or
without the body parser.

## Example apps

[`examples/`](../../examples/README.md) has a working app for Next.js, Express, Fastify, Koa, NestJS,
Hono and Vue, and one web-standard app that runs unchanged on Node, Bun and Deno. It also has starters
with a real database for Next.js, Express and Cloudflare Workers. A Playwright suite in `examples/e2e`
signs up, signs in, opens a protected page and signs out, and CI runs it on every pull request.

## Related pages

- [Sessions, cookies and CSRF](sessions.md)
- [Plugins and rate limits](plugins.md)
- [Runtimes: Node, Bun, Deno and edge](runtimes.md)
