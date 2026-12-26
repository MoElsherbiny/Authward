# Sessions, cookies and CSRF

A session records that a user signed in on one device. Every sign-in creates one, and the browser holds
its token in a signed cookie. This page covers reading sessions, how long they last, where they are
stored and how they are protected.

```ts
// On your server: who is signed in?
const data = await auth.api.getSession({ headers: request.headers })
if (!data) return new Response('Sign in first.', { status: 401 })
return Response.json({ email: data.user.email })
```

In the browser, use [`useSession`](client.md#the-session). A server read must also pass on the renewed
cookie to keep active users signed in. The integrations do that for you; see
[Reading the session on your server](integrations.md#reading-the-session-on-your-server).

## Options

Every option has a default, so start with none:

```ts
createAuth({
  session: {
    expiresIn: 60 * 60 * 24 * 7, // seconds; default 7 days, at most 400 days
    updateAge: 60 * 60 * 24, // extend once a day; not longer than expiresIn
    disableSessionRefresh: false,
    maxLifetime: 60 * 60 * 24 * 30, // never past this after sign-in; default 30 days or expiresIn
    cookieCache: { enabled: false, maxAge: 300 }, // at most 1 day
    storeSessionInDatabase: false, // with secondaryStorage: keep a database copy too
    freshAge: 60 * 10, // how new a sign-in must be for risky changes; default 10 minutes
    bearer: false, // accept Authorization: Bearer for clients without cookies
  },
  secondaryStorage: redis, // optional: see Secondary storage
  advanced: {
    cookiePrefix: 'authward',
    useSecureCookies: true, // default: on for HTTPS, off for plain http on localhost
    crossSubDomainCookies: { enabled: false, domain: 'example.com' },
    cookies: { sameSite: 'lax', partitioned: false }, // see "Apps on another site"
    ipAddressHeaders: ['cf-connecting-ip'], // default: none trusted
    trustedProxies: 1, // how many proxies add to that header, or their ranges
    disableCSRFCheck: false,
  },
})
```

## Tokens and cookies

- A session token is 256 random bits. The database keeps only its SHA-256 hash.
- The `<prefix>.session_token` cookie holds the token signed with HMAC-SHA-256.
- Cookies are `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` with the `__Host-` prefix
  on HTTPS, so no other host, not even a subdomain, can set or overwrite them. With
  `crossSubDomainCookies`, they carry a `Domain` and the `__Secure-` prefix instead.
- Set `crossSubDomainCookies.domain` to the parent, such as `example.com`, to share cookies between
  `app.example.com` and `api.example.com`. Left out, it is the host of `baseURL` (or `AUTH_URL`),
  which covers only that host and names under it.
- A cookie that fails the signature check, or points to a missing or expired session, is
  cleared, also when the request is refused with a 401.

## Lifetime

A session lasts `expiresIn`. Once it is older than `updateAge` since it was last extended,
the next request moves its expiry forward and sends a fresh cookie, but never past `maxLifetime`
after sign-in, so a stolen session can't be kept alive forever. A server read that can't send the
cookie leaves the session alone.

Every sign-in issues a new token, and a password change replaces the token of the current session.

A session made with its own shorter `expiresIn`, such as an admin impersonating a user, is never
extended. Changing `session.expiresIn` later applies to every other session.

## Apps on another site

`SameSite=Lax` cookies are sent between subdomains of one site, such as `app.example.com` and
`api.example.com`, but not between two sites, such as `my-app.vercel.app` and `my-api.fly.dev`, or
inside someone else's iframe. CORS headers don't change that. In order of preference:

1. Put both on one domain, or proxy `/api/auth` through the app's own host.
2. Set `advanced.cookies: { sameSite: 'none', partitioned: true }`. It needs https. Browsers keep a
   partitioned cookie per top-level site, so an embedded app stays signed in only in that place.
3. Use [bearer tokens](#bearer-tokens), which page scripts can read.

The Origin check covers every change whatever `sameSite` is, so list the app's origin in
`trustedOrigins`.

## Custom session data

Declare extra fields, then fill them on the server. They work the same in the database, in
secondary storage and in both:

```ts
export const auth = createAuth({
  session: {
    additionalFields: {
      workspaceId: { type: 'string', required: false },
      locale: { type: 'string', required: false, input: true }, // clients may set this one
      theme: { type: 'string', defaultValue: 'light' },
    },
    // For every new session, wherever it is stored. An error stops the sign-in.
    initialFields: async ({ userId }) => ({ workspaceId: await lastWorkspace(userId) }),
    // Added to what getSession answers, next to `session` and `user`.
    extend: async ({ user }) => ({ permissions: await permissionsOf(user.id) }),
  },
})

// From your server, after your own check. Any extra field, never over HTTP:
await auth.api.setSessionFields({ body: { sessionId, fields: { workspaceId: 'w2' } } })

const data = await auth.api.getSession({ headers })
data?.permissions // typed from `extend`, here and in the client's useSession
```

The database needs a column for each field, so run `npx @authward/cli generate` or `migrate` after you
add one.

- Clients change fields marked `input: true` with `POST /update-session`. Any other field gives
  `VALIDATION_ERROR`, so a client can't set what your server relies on.
- In a plugin or endpoint, `startSession(ctx, userId, { data })` sets fields on a new session.
- Extra fields move to the new session when a session is rotated.
- `extend` runs on every `getSession` call, also when the cookie cache answers, so keep it quick.
  `requireSession` in endpoints does not run it. It can't replace `session` or `user`.
- `databaseHooks` for `session` don't run with secondary storage only. `initialFields` always does.

## Cookie cache

With `cookieCache.enabled`, `getSession` also sets `<prefix>.session_data`: a signed copy
of the session and user, valid for `maxAge` seconds and bound to the token. Requests read
it without touching the database. **A revoked session can keep working for up to `maxAge`
on requests that use the cache.** `listSessions`, the revoke endpoints and anything built
on `requireSession` always check the database. Pass `?disableCookieCache=true` to
`getSession` to skip it. Any call that may change the user or session drops the cached copy in
that browser, so a new email shows at once; other browsers see it within `maxAge`. A copy too large
for a cookie (about 3,800 characters) is not cached, and the database is read as usual.

## Bearer tokens

Mobile apps, CLIs and other clients that can't keep cookies can turn on `session.bearer`.
Every response that sets the session cookie then also sends the signed token in a
`set-auth-token` header. Send it back as `Authorization: Bearer <token>`:

```ts
createAuth({ session: { bearer: true } })

const response = await fetch(`${url}/api/auth/sign-in/email`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password }),
})
const token = response.headers.get('set-auth-token')
await fetch(`${url}/api/auth/get-session`, { headers: { authorization: `Bearer ${token}` } })
```

- The value is the same signed token as the cookie, so a raw or changed token is refused.
- A valid token wins when a request sends both. With an invalid one, the cookie counts.
- Sign-out with the header revokes that session, so the token stops working at once.
- Requests that send an `Origin` still pass the Origin check, so a browser page on another
  site can't use a token it doesn't have. Add your app's origin to `trustedOrigins` if a
  browser app on another origin uses bearer tokens.
- **Any script that can read the header can use the token.** In browsers prefer cookies,
  which scripts can't read. If a browser app on another origin must read the header, list
  it in your CORS `Access-Control-Expose-Headers`.

## Secondary storage

Set `secondaryStorage` to keep sessions in a key-value store, which saves a database query for each
check. The user is still read from the database, so a ban or a new name applies at once. Pick one:

- **Redis, Valkey or Upstash:** `redisStorage` from `@authward/core/redis`. See
  [Shared storage with Redis](../guides/shared-storage.md).
- **Cloudflare Workers:** `durableObjectStorage` or `kvStorage` from [`@authward/workers`](workers.md).
- **Tests:** `memoryStorage()` from `@authward/memory`.
- **Your own:** an object with `get(key)`, `set(key, value, ttl?)` and `delete(key)`, where `ttl` is in
  seconds. Add `increment(key, ttl)`, one atomic step, and rate limits and account lockout count there
  too. Without it they count in the database.

Keys expire with the session. With `session.storeSessionInDatabase: true`, sessions are written to both
and read from storage first. With storage only, database hooks for `session` do not run.

## Endpoints

| Endpoint                      | Needs a session | Body                       | Effect                                          |
| ----------------------------- | --------------- | -------------------------- | ----------------------------------------------- |
| `GET /get-session`            | no              |                            | `{ session, user }` or `null`; may extend it    |
| `GET /list-sessions`          | yes             |                            | live sessions, newest first, without token hash |
| `POST /revoke-session`        | yes             | `{ sessionId, password? }` | ends one of your sessions; `404` if not yours   |
| `POST /revoke-other-sessions` | yes             | `{ password? }`            | ends every session but this one                 |
| `POST /revoke-sessions`       | yes             | `{}`                       | ends every session and clears the cookies       |
| `POST /sign-out`              | no              | `{}`                       | ends this session if any and clears the cookies |
| `POST /update-session`        | yes             | extra fields               | changes fields marked `input: true`             |
| `setSessionFields`            | server only     | `{ sessionId, fields }`    | sets any extra session field                    |

`getSession` takes `disableCookieCache` and `disableRefresh` in its query.

Ending a session other than the current one needs the current password or a fresh session: one that
started, or was confirmed with the password or a second factor, within `session.freshAge` (10 minutes
by default; `0` always asks). Otherwise the answer is `403 SESSION_NOT_FRESH`.
This stops someone with a stolen session from signing the real owner out and staying in.

## Helpers for endpoints and plugins

| Helper                                | What it does                                                       |
| ------------------------------------- | ------------------------------------------------------------------ |
| `getCurrentSession(ctx, opts)`        | the signed-in session and user, or `null`                          |
| `requireSession(ctx)`                 | the same, skipping the cache; throws `UNAUTHORIZED`                |
| `startSession(ctx, userId, options?)` | creates a session, with extra fields if given, and sets its cookie |
| `rotateSession(ctx, id)`              | replaces a session's token and sets the new cookie                 |
| `ctx.context.sessions`                | create, find, refresh, list, revoke and rotate sessions            |

## CSRF

Cross-site request forgery is another site making a visitor's browser send a request with their
cookies. Every `POST`, `PUT`, `PATCH` and `DELETE` must come from `baseURL`, a `trustedOrigins`
entry, or, with no `baseURL`, the request's own origin. The origin is read from `Origin`,
then `Referer`. A request with neither passes when its `Sec-Fetch-Site` is `same-origin` or `none`, or,
without that header too, when it sends no cookies. Otherwise it fails with `403 INVALID_ORIGIN`.

An `auth.api` call is checked by the same rule when you pass the visitor's `Origin` or `Referer` in
`headers` or `request`. Without them, and without a `request`, it is trusted.

`advanced.disableCSRFCheck` turns the check off. It is only for tests.

## Client IP and user agent

Each session records the user agent (up to 512 characters) and the client IP. The IP comes from
the first header in `advanced.ipAddressHeaders` that holds one. `CLIENT_IP_HEADERS` from
`@authward/core` names the header of common hosts:

```ts
import { CLIENT_IP_HEADERS, createAuth } from '@authward/core'

createAuth({ advanced: { ipAddressHeaders: CLIENT_IP_HEADERS.cloudflare } })
```

Only name a header your host sets itself, and only when every request comes through it.

A list such as `x-forwarded-for` grows by one address per proxy. By default the last one counts,
which is right for one proxy. With a CDN in front of a load balancer, say how many proxies you run,
or their ranges, and the last address none of them added is used:

```ts
createAuth({ advanced: { ipAddressHeaders: ['x-forwarded-for'], trustedProxies: 2 } })

createAuth({
  advanced: {
    ipAddressHeaders: ['x-forwarded-for'],
    trustedProxies: ['10.0.0.0/8', '203.0.113.0/24'],
  },
})
```

Addresses with a port, such as `1.2.3.4:5678`, are read too. With no header set, the Node, Express,
Koa, Fastify, NestJS and AdonisJS adapters pass on the address that connected; a private one is
taken for a proxy and ignored. Your own adapter can do the same with
`setConnectionAddress(request, address)`.

## Related pages

- [Typed client](client.md#the-session): the session in the browser
- [Plugins and rate limits](plugins.md): what the client IP is used for
- [Multiple accounts on one browser](multi-session.md)
