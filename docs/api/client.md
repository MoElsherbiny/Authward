# Typed client

`@authward/client` calls your Authward server from browsers and apps. It reads the
server's type, so every method, input and result matches the server, plugins included.

```ts
// auth-client.ts
import { createAuthClient } from '@authward/client'
import type { auth } from './auth' // type-only: no server code is bundled

export const authClient = createAuthClient<typeof auth>({
  baseURL: 'https://api.example.com', // leave out on the same origin
})
```

In React, Vue, Svelte or Solid, import `createAuthClient` from
[your framework's entry](#the-session) instead, such as `@authward/client/react`. It is the same client
with a session hook.

## Calling endpoints

Each route becomes a method. `/sign-in/email` is `authClient.signIn.email`, and
`/get-session` is `authClient.getSession`.

```ts
const { data, error } = await authClient.signIn.email({ email, password })
if (error) showMessage(error.message) // error.code and error.status are set too
```

- Methods return `{ data, error }` and never throw for an HTTP error.
- A network failure, also one while the answer is being read, returns status `0` with the code
  `NETWORK_ERROR`. A request you stopped with `signal` returns `ABORTED`.
- An answer that isn't in Authward's format, such as a proxy's error page, returns `UNKNOWN_ERROR`, or
  `INVALID_RESPONSE` when the status was a success.
- A rate-limited call sets `error.retryAfter`, the seconds to wait from the `Retry-After` header.
- Dates in fields named `...At` or `expires...` come back as `Date` objects.
- Server-only endpoints, such as `getAccessToken`, are not on the client. Call them on `auth.api`.
- Cookies are sent with `credentials: 'include'`. An app on another origin needs two things on the
  server: its origin in `trustedOrigins`, and CORS headers from your framework, because Authward
  sends none. See [Another origin](#another-origin).
- `authClient.$fetch({ path: '/ok', method: 'GET' })` calls any route by path. Pass `body` and
  `query` when the route takes them.

## Options

| Option           | Default         | What it does                                                            |
| ---------------- | --------------- | ----------------------------------------------------------------------- |
| `baseURL`        | current origin  | Where the server runs                                                   |
| `basePath`       | `/api/auth`     | The path the handler is mounted on                                      |
| `fetch`          | global `fetch`  | A custom fetch, for tests or React Native                               |
| `headers`        | none            | Headers sent with every call                                            |
| `refetchOnFocus` | `true` in a tab | Ask for the session again when the tab is visible                       |
| `loadOnServer`   | `false`         | Load the session without a page: only for a client made for one visitor |
| `pathMethods`    | none            | HTTP methods of routes the client can't guess                           |
| `plugins`        | none            | Client plugins that add or override methods                             |
| `redirect`       | browser jump    | What to do with a `{ url, redirect }` answer                            |

## Another origin

When the app runs on `https://app.example.com` and the server on `https://api.example.com`, add the
app to `trustedOrigins` and let your framework answer the browser's CORS check before the auth
routes:

```ts
// Hono
app.use('/api/auth/*', cors({ origin: 'https://app.example.com', credentials: true }))
// Express
app.use('/api/auth', cors({ origin: 'https://app.example.com', credentials: true }))
// Fastify
await app.register(cors, { origin: 'https://app.example.com', credentials: true })
```

`cors` comes from `hono/cors`, `cors` and `@fastify/cors`. NestJS has `app.enableCors({ ... })` with
the same options. Name the origin: browsers refuse `*` with cookies.

## Extra fields

Fields from `user.additionalFields`, `session.additionalFields` and plugins are typed everywhere:
in results, in `useSession`, and in the bodies of `signUp.email` and `updateUser`.

```ts
import { createAuthClient } from '@authward/client/react'
import { createAuth } from '@authward/core'

// On the server, in auth.ts
export const auth = createAuth({
  database,
  user: { additionalFields: { company: { type: 'string' } } },
})
type User = typeof auth.$Infer.User // includes company

// In the browser, in auth-client.ts
const authClient = createAuthClient<typeof auth>()
await authClient.signUp.email({ name, email, password, company: 'Acme' }) // company is required
authClient.useSession().data?.user.company // string
```

A field is optional in a body when it has `required: false` or a `defaultValue`. Fields with
`input: false` can't be sent, and fields with `returned: false` never come back.

The database needs a column for each field: run `npx @authward/cli generate` or `migrate` after you add
one.

## The session

```tsx
import { authClient } from './auth-client' // made with createAuthClient from '@authward/client/react'

export function Account() {
  const { data, isPending } = authClient.useSession()
  if (isPending) return null
  return data ? <p>Signed in as {data.user.email}</p> : <a href="/sign-in">Sign in</a>
}
```

`authClient.$session` is one store shared by every component. It loads on first use,
shares a request when several components ask at once, refetches when the tab is visible
again, and tells other open tabs after sign-in or sign-out.

| Import                    | What you get                                  |
| ------------------------- | --------------------------------------------- |
| `@authward/client/react`  | `authClient.useSession()` hook                |
| `@authward/client/vue`    | `authClient.useSession()` returns a ref       |
| `@authward/client/svelte` | `authClient.session` readable store           |
| `@authward/client/solid`  | `authClient.useSession()` returns an accessor |
| `@authward/angular`       | `injectSession()` signal, guards, interceptor |

Each one gives `{ data, error, isPending, isRefetching }`:

- `isPending` is true until the first answer, so `isPending ? null : ...` never takes a page away
  later. It is true once more only when somebody just signed up and the new session is on its way.
- `isRefetching` is true while a later check runs.
- When a check fails, `error` is set and `data` keeps its value, so going offline signs nobody
  out. Only an empty answer or a 401 clears it.

Angular has its own package, described in
[Angular](angular.md). React Native and Expo apps use `@authward/expo`, which keeps the
token in secure storage; see [React Native and Expo](expo.md).

## Server rendering

During a server render the store never loads: the module is shared by all visitors. Pass the
session your server already read, and the first render shows it:

```tsx
// Next.js: a Server Component reads the session
import { getSession } from '@authward/next'
import { headers } from 'next/headers'

const session = await getSession(auth, await headers())
return <Header session={session} />
```

```tsx
// Header.tsx, 'use client': shows it. The client comes from `@authward/client/react`.
import { authClient } from './auth-client'

const { data } = authClient.useSession(session)
```

`useSession(session)` takes it in Vue and Nuxt, and in Solid and SolidStart, too: read it with
`useAsyncData` or `createAsync` first. In SvelteKit, return it from the root layout's `load`, render
from `data`, and call `authClient.$session.hydrate(data.session)` in the browser. In Angular, make
the client with `createClient`, as [Angular](angular.md) describes. The session is checked with
the server once the page is up.

## Plugins

A server plugin's endpoints show up on the client with no other change. A client plugin is
needed only when a route's HTTP method can't be guessed (`pathMethods`), or when a route changes who is
signed in, so the session is loaded again after it (`sessionRoutes`):

```ts
createAuthClient<typeof auth>({
  plugins: [
    adminClient(),
    { id: 'kiosk', pathMethods: { '/kiosk/open': 'POST' }, sessionRoutes: ['/kiosk/'] },
  ],
})
```

The first-party ones, such as `adminClient`, `twoFactorClient` and `organizationClient`, come from
`@authward/plugins/client`.

## Google One Tap

`googleOneTap(authClient, { clientId })` from `@authward/client/one-tap` shows Google's prompt and
signs the user in. See [Native and one-tap sign-in](social.md#native-and-one-tap-sign-in).
The prebuilt sign-in screens show it with [`oneTap`](ui.md#google-one-tap).

## Redirects

Social sign-in and linking answer `{ url, redirect: true }`. In a browser the client goes
to that URL for you. Pass your own `redirect(url)` to open it another way, such as an in-app
browser in React Native. Only `http` and `https` URLs are followed. Send
`disableRedirect: true` in the body to get the URL back without leaving the page.

## Related pages

- [Error handling](../guides/error-handling.md): `{ data, error }`, `VALIDATION_ERROR` and `retryAfter`
- [Prebuilt UI](ui.md): ready-made screens built on `createAuthClient`
- [Sessions, cookies and CSRF](sessions.md): cookies, CORS and `trustedOrigins`
- [Angular](angular.md), [React Native and Expo](expo.md) and [Desktop apps](desktop.md)
