# Admin dashboard

`@authward/dashboard` is a ready-made admin app you mount at a route, such as `/auth-admin`. Use it to
look after users, sessions, keys and the audit log without building screens of your own. It has light
and dark themes that follow the system setting.

It needs the [`admin`](admin.md) plugin, and [`twoFactor`](plugins.md#twofactor) so that admins can
confirm a second factor. The other plugins each fill a tab.

## What it shows

| Tab           | What it shows                                                     | Permission          | Plugin          |
| ------------- | ----------------------------------------------------------------- | ------------------- | --------------- |
| Overview      | Totals of what the role may list, and the latest events           | `user:list`         | `admin`         |
| Users         | Search by email, filter banned or unverified, open a user         | `user:list`         | `admin`         |
| Sessions      | Live sessions with device and IP address                          | `session:list`      |                 |
| Organizations | Organizations with member counts                                  | `organization:list` | `organization`  |
| SSO           | OpenID Connect and SAML connections, with their identity provider | `sso:list`          | `sso` or `saml` |
| API keys      | Key names, the first characters, owner, last use. Never the hash  | `api-key:list`      | `apiKey`        |
| Webhooks      | Endpoints, deliveries, and a button to send one again             | `webhook:list`      | `webhooks`      |
| Audit log     | Every event, filtered by type or user, with a check and an export | `audit-log:read`    | `auditLog`      |

A role sees only the tabs its permissions cover, and the address of any other page reads nothing.
The built-in `admin` role has them all; list them for roles of your own. Sending a webhook again
needs `webhook:replay`.

**Verify** on the audit log checks every signature. **Export CSV** downloads all events the filter
matches and records `audit-log.exported`. Sessions kept only in secondary storage can't be listed
across users: open a user to see and end theirs.

On a user's page an admin can change the role, ban for a set time with a reason, lift a
ban, end one session or all of them, and delete the user after typing their email address.

## Mount it

1. Install the package: `pnpm add @authward/dashboard`.
2. Add the plugins, and make yourself an admin as in [Your first admin](admin.md#your-first-admin).
3. Create the dashboard and send it the requests under its path.

```ts
import { createDashboard } from '@authward/dashboard'
import { auth } from './auth'

const dashboard = createDashboard(auth, {
  basePath: '/auth-admin',
  signInURL: '/sign-in',
})
```

`dashboard.handler(request)` takes a web `Request` and returns a `Response`. Send it every
`GET` and `POST` under the base path:

```ts
// Hono
app.all('/auth-admin', (c) => dashboard.handler(c.req.raw))
app.all('/auth-admin/*', (c) => dashboard.handler(c.req.raw))

// Next.js: app/auth-admin/[[...path]]/route.ts
export const GET = (request: Request) => dashboard.handler(request)
export const POST = GET
```

The [Hono example](../../examples/hono-app) mounts it and seeds demo data with
`pnpm --dir examples/hono-app demo`.

## Options

| Option            | Default         | What it does                                             |
| ----------------- | --------------- | -------------------------------------------------------- |
| `basePath`        | `/auth-admin`   | Where the dashboard lives. No trailing `/`               |
| `title`           | the `appName`   | Shown in the top bar                                     |
| `stepUpWithin`    | `900` (seconds) | How recent the admin's second factor must be, 60 to 3600 |
| `signInURL`       | `/`             | Where the "Sign in" button goes. A path on your site     |
| `afterSignOutURL` | `/`             | Where "Sign out" sends the admin. A path on your site    |
| `maxBodySize`     | `1048576`       | Largest form it reads, in bytes. Over it, `413`          |

`stepUpWithin: false` turns off the second-factor check. Do this only for a local demo.
Bad options throw `INVALID_OPTIONS` when the dashboard is made.

## Who gets in

1. No session: `401` and a sign-in page.
2. A session whose role cannot list users: `403`. The admin plugin's own `permissions` route
   answers what the role allows, so custom roles work the same way here.
3. An admin without a recent second factor: `403` and a code form. Admins without
   two-factor are asked to turn it on first. The code goes to `/two-factor/step-up`, which
   allows 5 wrong codes in 15 minutes and refuses a code from a time step already used.
4. Otherwise the dashboard opens. Each page and action checks all of this again.

## Security

- Every change is a `POST` to an admin route through `auth.handler`. The admin plugin checks
  the permission, refuses actions on yourself or on stronger roles, applies its rate limit
  of 60 calls a minute, and writes the `admin.*` audit event with the admin as the actor.
- Forms carry a token made with HMAC from the session id, compared in constant time, and the
  `Origin` header must be your site. A missing or wrong token, or another site's origin,
  changes nothing.
- No page runs a script. The policy is `default-src 'none'`, styles by nonce,
  `form-action 'self'` and `frame-ancestors 'none'`. Pages are `no-store` and send
  `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `nosniff` and same-origin
  opener and resource policies.
- Everything from the database is escaped. Lists read only named fields, so a key hash or a
  password hash never reaches a page.
- Result messages are fixed text picked by code. Redirects stay inside the dashboard.
- Unknown errors are logged and answered with a plain `500`.

The full list is in the [threat model](../security/threat-model.md#admin-dashboard).

## Related pages

- [Admin and user management](admin.md): roles, permissions, bans and impersonation
- [Audit log](audit-log.md): viewing and verifying events shown in the dashboard
- [Operating Authward](../guides/operating-authward.md#the-admin-dashboard): day-to-day workflows
