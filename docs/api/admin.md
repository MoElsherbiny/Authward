# Admin and user management

The `admin` plugin lets your team look after users: list, search, create and edit them,
set roles, ban, set passwords, end sessions, remove accounts, and sign in as a user to help
them. Every route checks a permission, refuses to act on a stronger admin, and records an
`admin.*` event with the admin as the actor, so the audit log shows who did what.

```ts
import { createAuth } from '@authward/core'
import { admin, auditLog, twoFactor } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [
    twoFactor({ stepUp: true }),
    admin({ adminUserIds: [process.env.OWNER_ID!], stepUpWithin: 300 }),
    auditLog(),
  ],
})
```

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds `role`, `banned`, `banReason` and
`banExpires` to `user`, and an `impersonation` table.

## Your first admin

1. Sign up as an ordinary user, and copy your user id from the `user` table or from `getSession`.
2. Put it in `adminUserIds`. That user holds every permission, whatever their role.
3. Turn on [two-factor](plugins.md#twofactor) for that user. Setting a role, setting a password,
   removing a user and impersonating need a recent second factor.
4. Give other people a role with `setRole`:

```ts
import { createAuthClient } from '@authward/client'
import { adminClient, twoFactorClient } from '@authward/plugins/client'
import type { auth } from './auth'

const authClient = createAuthClient<typeof auth>({ plugins: [adminClient(), twoFactorClient()] })

await authClient.twoFactor.stepUp({ code }) // a code from the admin's authenticator app
await authClient.admin.setRole({ userId, role: 'admin' })
```

For ready-made screens, mount the [dashboard](dashboard.md).

## Roles and permissions

Two roles come built in: `admin` has every permission and `user` has none. Make your own with
the same access helpers the organization plugin uses:

```ts
import { adminAccessControl, adminUserRole, admin } from '@authward/plugins'

const support = adminAccessControl.newRole({ user: ['list', 'get', 'ban'], session: ['list'] })

admin({ roles: { admin: adminUserRole, support, user: adminAccessControl.newRole({}) } })
```

| Resource       | Actions                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------- |
| `user`         | `create`, `list`, `get`, `update`, `set-role`, `ban`, `impersonate`, `delete`, `set-password` |
| `session`      | `list`, `revoke`                                                                              |
| `api-key`      | `list`, `revoke`                                                                              |
| `audit-log`    | `read`                                                                                        |
| `organization` | `list`                                                                                        |
| `sso`          | `list`                                                                                        |
| `webhook`      | `list`, `replay`                                                                              |

The last four open pages of the [dashboard](dashboard.md).

Rules that hold whatever the roles say:

- Anything not granted is refused (`ADMIN_PERMISSION_DENIED`, 403).
- An admin can act only on users whose roles grant nothing the admin lacks, and can only
  grant roles they fully hold. So a support agent cannot ban an admin or make anyone admin.
- `adminUserIds` are owners: they hold every permission, and only another owner can act on them.
- No admin can ban, remove, demote, set the password of, or impersonate themselves.
- `role` and the ban fields can never be set from sign-up or `/update-user`.

## Endpoints

| Name                 | Method and path                    | Permission          |
| -------------------- | ---------------------------------- | ------------------- |
| `listUsers`          | `GET /admin/list-users`            | `user:list`         |
| `getUser`            | `GET /admin/get-user`              | `user:get`          |
| `createUser`         | `POST /admin/create-user`          | `user:create`       |
| `adminUpdateUser`    | `POST /admin/update-user`          | `user:update`       |
| `setRole`            | `POST /admin/set-role`             | `user:set-role`     |
| `banUser`            | `POST /admin/ban-user`             | `user:ban`          |
| `unbanUser`          | `POST /admin/unban-user`           | `user:ban`          |
| `setUserPassword`    | `POST /admin/set-user-password`    | `user:set-password` |
| `removeUser`         | `POST /admin/remove-user`          | `user:delete`       |
| `listUserSessions`   | `GET /admin/list-user-sessions`    | `session:list`      |
| `revokeUserSession`  | `POST /admin/revoke-user-session`  | `session:revoke`    |
| `revokeUserSessions` | `POST /admin/revoke-user-sessions` | `session:revoke`    |
| `listUserApiKeys`    | `GET /admin/list-api-keys`         | `api-key:list`      |
| `revokeUserApiKey`   | `POST /admin/revoke-api-key`       | `api-key:revoke`    |
| `impersonateUser`    | `POST /admin/impersonate-user`     | `user:impersonate`  |
| `stopImpersonating`  | `POST /admin/stop-impersonating`   | none                |
| `adminHasPermission` | `POST /admin/has-permission`       | none (own roles)    |
| `adminPermissions`   | `GET /admin/permissions`           | none (own roles)    |

`adminPermissions` answers everything the signed-in admin's role allows, for admin screens of your
own.

### List users

```ts
const { data } = await authClient.admin.listUsers({
  query: { searchValue: 'ada', filterField: 'role', filterValue: 'support', limit: 20 },
})
// { users, total, limit, offset }
```

| Query                        | Values                                                                      |
| ---------------------------- | --------------------------------------------------------------------------- |
| `searchValue`, `searchField` | Text to find in `email` (the default) or `name`                             |
| `filterField`, `filterValue` | `role`, or `banned` or `emailVerified` with `'true'` or `'false'`           |
| `sortBy`, `sortDirection`    | `createdAt` (the default), `email` or `name`; `desc` (the default) or `asc` |
| `limit`, `offset`            | At most 100 users a page. Default 50                                        |

Filtering by `role` finds people who hold it among other roles. Users come without any secret.

### Update a user

`adminUpdateUser` changes `name`, `image`, `emailVerified` and your extra user fields. It never
changes the email: the user does that themselves, with a confirmation link.

## Risky actions need a recent proof

Setting a role, setting a password, removing a user and impersonating require a second-factor
proof from the last 600 seconds by default. So add `twoFactor({ stepUp: true })`, and have every admin
turn on two-factor.

A missing or stale proof returns `STEP_UP_REQUIRED`. Ask for a
[step-up check](plugins.md#step-up-before-sensitive-changes), then retry the action. Set
`stepUpWithin` to a shorter window for a stricter policy. `stepUpWithin: false` asks only for a recent
sign-in (`SESSION_NOT_FRESH`), which is weaker.

If your app already has admins, turn on two-factor before you add this, so that nobody is locked out:

1. Add `twoFactor({ stepUp: true })`, create its tables and deploy a page to set it up.
2. Have every admin set up two-factor and keep the backup codes somewhere other than that device.
3. Add the `admin` plugin, then change a role with an old session. It should answer `STEP_UP_REQUIRED`.

## Bans

`banUser` takes `banReason` and `banExpiresIn` (seconds; no value means until lifted). It ends
every session of the user at once. The ban is checked in the sign-in gate, so it stops every
sign-in method: password, social, passkey, magic link, codes and email verification links.
When `banExpires` has passed, the next sign-in works and clears the ban.

A sign-in that is checking a password at the moment of the ban ends without a session.

`setUserPassword` checks your password rules and history, then ends every session of the user.

## Removing a user

`removeUser` first records `admin.user-removal-requested`. Once the user is gone, `user.deleted`
follows, with the admin as `actorId`. When `beforeDelete` or a plugin refuses, only the first event
is sent.

## Impersonation

`impersonateUser` signs the admin in as the user to see what they see. It is built to be safe:

- It lasts `impersonationSessionDuration` seconds (default 3600, at most 86400), always ends a
  minute or more before a normal session would (`session.expiresIn`), and is never extended.
- Admins can't be impersonated, unless you set `allowImpersonatingAdmins`. Banned users, and users
  their company's directory turned off, never can.
- While impersonating, every change is refused with `IMPERSONATION_FORBIDDEN` except sign-out,
  `stopImpersonating`, permission and relation checks, `check-slug`, and choosing the open
  organization or team. Reads work, except links that change something and data exports.
- You can open more routes with `impersonationAllowedPaths`. A route that adds or weakens a way in,
  gives someone access or changes the account can never be opened, and neither can a path that is no
  route: both fail at start-up. That covers the password, email, profile, phone number, two-factor,
  passkeys, linked accounts, sessions, API keys, trusted devices, consent, SSO setup, deletion, admin
  routes, and inviting, accepting or changing roles in organizations.
- Your own plugins take part: set `blockImpersonation: true` on an endpoint that must stay closed,
  also on a `GET` that changes something, and `allowImpersonation: true` on a `POST` that only reads.
- `getSession` returns `session.impersonatedBy` with the admin's id, so your app can show a
  banner.
- `stopImpersonating` ends the user's session and gives the admin a new token for their own
  session, so a copied impersonation cookie stops working.

## Options

| Option                         | Default            | Description                                      |
| ------------------------------ | ------------------ | ------------------------------------------------ |
| `roles`                        | `admin` and `user` | Roles by name                                    |
| `defaultRole`                  | `user`             | The role of a new user                           |
| `adminUserIds`                 | `[]`               | Owners with every permission                     |
| `impersonationSessionDuration` | `3600`             | Seconds, from 60 to 86400                        |
| `allowImpersonatingAdmins`     | `false`            | Let admins impersonate other admins              |
| `impersonationAllowedPaths`    | `[]`               | Extra routes allowed while impersonating         |
| `stepUpWithin`                 | `600`              | Seconds since a second-factor check (30 to 3600) |

Rate limits: 60 calls a minute on `/admin/*`, and 5 a minute on impersonation and setting a
password.

## Error codes

`ADMIN_PERMISSION_DENIED` (403), `ADMIN_USER_NOT_FOUND` (404), `ADMIN_SESSION_NOT_FOUND`
(404), `ADMIN_ROLE_NOT_FOUND` (400), `CANNOT_ACT_ON_SELF` (400), `CANNOT_IMPERSONATE_ADMIN`
(403), `IMPERSONATION_FORBIDDEN` (403), `NOT_IMPERSONATING` (400).

## Security

- **Fail-closed role hierarchy.** Every admin action checks explicit permissions; admins cannot
  modify themselves, act on users holding permissions they lack, or grant stronger roles. Only
  another owner in `adminUserIds` can act on an owner.
- **Step-up enforcement.** High-risk actions (`setRole`, `setUserPassword`, `removeUser`,
  `impersonateUser`) require a recent second-factor proof (`stepUpWithin`, default 600 s). Keep
  `twoFactor({ stepUp: true })` enabled for all admins.
- **Read-only impersonation by default.** Impersonation sessions are short-lived, never extended,
  and block state-changing routes with an immutable blocklist covering credentials, MFA, sessions,
  API keys, roles and deletion.
- **Rate limits and audit trail.** `/admin/*` is limited to 60 requests/min (5/min for
  impersonation and setting passwords). Every action emits an `admin.*` event recording the acting
  admin as `actorId`.

## Related pages

- [Admin dashboard](dashboard.md): zero-JS admin interface built on this plugin
- [Roles and permissions](../guides/roles-and-permissions.md): designing custom roles
- [Audit log](audit-log.md): tamper-evident recording of `admin.*` events
- [Operating Authward](../guides/operating-authward.md): day-to-day user operations and incident handling
