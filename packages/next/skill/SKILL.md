---
name: authward-next
description: "Next.js App Router integration: route handlers, server sessions and cookies in Server Actions. Use when serving Authward from Next.js App Router: route handlers, getSession in Server Components and cookies in Server Actions."
---

# @authward/next

`@authward/next` connects Authward to a Next.js App Router app: it serves the auth routes, reads the
session in Server Components, and sets cookies from Server Actions.

## Install

You need Node.js 22.18 or later and a Next.js project that uses the App Router. The package uses
only web-standard APIs (`platform: 'neutral'`), so it also runs on Next.js Edge runtimes, Bun, Deno
and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The [example
app](https://github.com/MoElsherbiny/Authward/tree/main/examples/next-app) that the tests run uses
Next.js 16. The package doesn't import Next.js, so it has no peer range on the [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md).

```bash
pnpm add @authward/next @authward/core
# or
npm install @authward/next @authward/core
```

## Quick start

`@/lib/auth` is the file that exports `auth`, your Authward instance. If you don't have one yet,
start with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Serve the auth routes:

```ts
// app/api/auth/[...all]/route.ts
import { toNextJsHandler } from '@authward/next'
import { auth } from '@/lib/auth'

export const { GET, POST, PUT, PATCH, DELETE, OPTIONS } = toNextJsHandler(auth)
```

2. Check the session in each protected page:

```tsx
// app/dashboard/page.tsx
import { getSession } from '@authward/next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'

export default async function Dashboard() {
  const session = await getSession(auth, await headers())
  if (!session) redirect('/sign-in')
  return <h1>Hello {session.user.name}</h1>
}
```

3. To sign in from a Server Action, let `withCookies` set the cookie. Its `options` also keep the
   rate limits on, because anybody can post to a Server Action. Pass this one to React's
   `useActionState`, which gives your form the error message:

```ts
// app/sign-in/actions.ts
'use server'

import { isAuthwardError } from '@authward/core'
import { withCookies } from '@authward/next'
import { cookies, headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { auth } from '@/lib/auth'

export async function signIn(_previous: string | null, form: FormData): Promise<string | null> {
  const body = { email: String(form.get('email')), password: String(form.get('password')) }
  const incoming = await headers()
  try {
    await withCookies(await cookies(), (options) =>
      auth.api.signInEmail({ body, headers: incoming, ...options }),
    )
  } catch (error) {
    if (isAuthwardError(error)) return error.message // such as a wrong password
    throw error
  }
  redirect('/dashboard')
}
```

## What's included

- `toNextJsHandler(auth)` returns the handlers of every method for `app/api/auth/[...all]/route.ts`.
- `getSession(auth, headers)` reads the session in Server Components, Server Actions and route
  handlers. Where cookies can be set, pass the cookie store as a third argument, and the session is
  extended too.
- `extendSession(auth, request, response)` keeps active users signed in from `proxy.ts`, when the
  browser never calls `useSession`.
- `withCookies(cookieStore, fn)` runs an `auth.api` call, writes its cookies to Next.js, and returns
  the data or throws an `AuthwardError`. `forwardCookies(cookieStore, response)` only copies the
  cookies.
- `getSessionCookie(request)` is a quick check in `proxy.ts` or `middleware.ts` that a session
  cookie exists. It doesn't prove the session is valid, so protected pages and actions still call
  `getSession`.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Set `advanced.ipAddressHeaders` in `createAuth` to your host's trusted client-IP header (for
  example `CLIENT_IP_HEADERS.vercel` on Vercel) so rate limits apply per visitor.
- Always verify the session with `getSession` on the server; never treat `getSessionCookie` as an
  authorization check on its own.

## Rules for every change

- Read the secret from AUTH_SECRET. Never write a secret, token or password into code, logs or
  error messages.
- Keep the defaults: secure cookies, CSRF origin checks, rate limits and hashed tokens are on
  for a reason. Turn one off only when the person asks, and say what it costs.
- Check the session on the server for every protected route or action. Hiding a button in the
  browser is not access control.
- Pass user input through the endpoints, which validate it. Never build SQL or queries by hand
  from it.
- Run `npx @authward/cli generate` (or `migrate` for Kysely) after adding a plugin, since plugins
  add tables.

## More

Full docs: https://authward.buildwithsherbo.com/docs. The reference files next to this one hold the API pages:

- references/integrations.md
