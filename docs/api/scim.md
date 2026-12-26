# SCIM user provisioning

The `scim` plugin lets a company's identity provider manage its staff in your app with SCIM 2.0
(RFC 7643 and RFC 7644). When IT adds someone in Okta, Microsoft Entra ID, Google Workspace,
OneLogin or JumpCloud, the user appears in your app and joins the company's organization. When IT
turns someone off, their sessions end at once and every sign-in is refused, including passwords,
passkeys and social sign-in.

```ts
import { createAuth } from '@authward/core'
import { organization, scim, sso } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [organization(), sso(), scim({ defaultRole: 'member', membershipLimit: 500 })],
})
```

`scim` needs `organization` and `sso`. The directory may only manage emails on domains its
organization verified with [`sso`](sso.md), so one company's directory can never touch another's
users.

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds the `scimToken`,
`scimUser`, `scimGroup` and `scimGroupMember` tables.

## Mounting

Directories update and remove people with `PUT`, `PATCH` and `DELETE`. Mount those methods on the
auth route too. With only `GET` and `POST`, creating users works but **deactivating someone who left
is answered with 405**, and their access stays. In Next.js and SolidStart export all five methods,
and in Hono use `app.all`.

## Set it up for a customer

First verify the customer's email domain, as in [Enterprise SSO](sso.md#set-it-up-for-a-customer).
Then make a token from your own admin screens, after you have checked that the person may manage
that organization. The token routes are **server only**.

```ts
const { token, scimToken } = await auth.api.createScimToken({
  body: { organizationId, name: 'Okta' },
})
// Show `token` once. Only its hash is stored.
```

The customer pastes two values into their identity provider:

- **SCIM base URL:** `https://your-app.com/api/auth/scim/v2`
- **Bearer token:** the `token` you just showed them

To replace a token, make a second one, let the customer switch to it, then delete the old one with
`deleteScimToken({ body: { organizationId, id } })`.

| Route                    | What it does                                                    |
| ------------------------ | --------------------------------------------------------------- |
| `createScimToken`        | Makes a token for an organization, up to `maximumTokens`        |
| `listScimTokens`         | An organization's tokens, with their first characters and dates |
| `deleteScimToken`        | Stops a token at once                                           |
| `GET /scim/v2/Users`     | Lists users, with `filter`, `startIndex` and `count`            |
| `POST /scim/v2/Users`    | Creates a user, or links an existing verified account           |
| `GET /scim/v2/Users/:id` | One user                                                        |
| `PUT /scim/v2/Users/:id` | Replaces a user                                                 |
| `PATCH …/Users/:id`      | Changes part of a user, as Okta and Entra ID send it            |
| `DELETE …/Users/:id`     | Removes the user from the organization and blocks them          |
| `/scim/v2/Groups` routes | List, create, read, replace, patch and delete groups            |
| Discovery routes         | `ServiceProviderConfig`, `ResourceTypes` and `Schemas`          |

## What it keeps

A SCIM user is the app's user, so its `id` is the user id. The plugin keeps `userName`,
`externalId`, `displayName`, the primary email and `active`. Attributes it doesn't keep, such as
`title` or `phoneNumbers`, are accepted and ignored. Filters support `eq` on `userName`,
`externalId` and `emails.value`, which is what Okta and Entra ID send.

## Roles from groups

Map directory groups to organization roles with `groupRoles`. When IT adds someone to a group, or
takes them out, their role changes at once.

```ts
scim({ groupRoles: { 'Acme Admins': 'admin', Billing: 'billing' } })
```

Group names match without regard to case. Someone in several mapped groups gets the role listed
first, so list the strongest role first. Someone in no mapped group gets `defaultRole`. The roles
must be ones your `organization` plugin knows, or start-up fails. Without `groupRoles`, groups are
kept but roles are never changed. Owners are never changed, and `groupRoles` refuses an owner role.

A group's members must be users this organization's directory manages. Groups support `eq`
filters on `displayName` and `externalId`, and `excludedAttributes=members`, which Entra ID sends.
An organization can have up to 1,000 groups, each with up to 10,000 members.

## How it keeps tenants apart

- Each token belongs to one organization, starts with `scim_`, expires (365 days by default), and
  only its SHA-256 hash is stored. A missing, wrong, expired or deleted token gets the same 401.
- Every lookup is scoped to the token's organization. Another organization's user answers 404,
  as if it didn't exist.
- A new user's email must be on a domain that organization verified. An existing account is linked
  only if its email is already verified, so nobody can sign up first and be adopted later.
- The directory can't make anyone an owner, and deleting an owner leaves their membership in place.
- The directory speaks for an account only while its email is on a domain the organization verified.
  After the address moves elsewhere, or the domain is given up, it can end the membership
  (`scim.user-detached`) but no longer change the account or block its sign-in.
- Email changes are off by default. Turn them on with `allowEmailChange: true`; the new address must
  also be on a verified domain and not used by anyone else, and the user's sessions end.
- `/scim/v2/*` allows 600 requests a minute for each IP address, and every change is an audit event.

## Leavers, rehires and recycled names

A deleted user stays blocked, also when their `userName` goes to someone new: the new person gets an
account of their own. When the same email address comes back, the account is linked again. With the
same `externalId` it is the same person and everything works as before. With another one, or none, it
may be a new person with a recycled address, so the old password, passkeys, linked accounts, API keys
and sessions are removed first. Set `revokeCredentialsOnRemove` to remove them as soon as the
directory deletes someone.

A `PUT` that leaves out `active` keeps it as it is, so a profile update never turns a user back on.

## Options

| Option                      | Default            | What it does                                     |
| --------------------------- | ------------------ | ------------------------------------------------ |
| `defaultRole`               | `'member'`         | Role for users the directory adds. Never `owner` |
| `membershipLimit`           | the organization's | Most members an organization may have            |
| `revokeCredentialsOnRemove` | `false`            | Remove every way in when a user is deleted       |
| `maximumTokens`             | `3`                | Most tokens per organization                     |
| `tokenLifetime`             | 365 days           | How long a token lasts, in seconds               |
| `allowEmailChange`          | `false`            | Lets the directory change a user's email         |
| `groupRoles`                | `{}`               | Organization roles for directory groups, by name |

## Events

`scim.token-created`, `scim.token-deleted`, `scim.user-provisioned`, `scim.user-deactivated`,
`scim.user-reactivated`, `scim.user-removed`, `scim.user-detached`, `scim.group-created`,
`scim.group-updated`, `scim.group-deleted` and `scim.role-changed`. `scim.user-deactivated` and
`scim.user-removed` carry the number of sessions ended.

## Not supported

Bulk requests, sorting, ETags and password changes. The `ServiceProviderConfig` route says so, and
identity providers fall back to one request at a time.

## Security

- **Strict tenant and domain boundaries.** Every SCIM token is scoped to one organization, stored
  only as a SHA-256 hash (`scim_` prefix, default 365-day expiry), and may manage only email
  addresses on domains verified for that organization via [`sso`](sso.md).
- **Server-only token management.** `createScimToken`, `listScimTokens` and `deleteScimToken` run
  only on `auth.api`; authorize the caller's organization permissions before invoking them.
- **Immediate deprovisioning and credential hygiene.** Deactivating or deleting a user ends all
  active sessions and blocks every sign-in method at once. Recycled email addresses with a new
  `externalId` strip prior passwords, passkeys, linked accounts and API keys before reprovisioning;
  enable `revokeCredentialsOnRemove` to strip them immediately on delete.
- **Limits and rate caps.** `/scim/v2/*` is limited to 600 requests/min per IP, up to 3 tokens per
  organization (`maximumTokens`), 1,000 groups, and 10,000 members per group. Directories can never
  grant or remove `owner` roles.

## Related pages

- [Set up SSO and SCIM](../guides/identity-providers/README.md) has steps for each identity provider.
- [Setup portal](sso-setup.md) lets a customer's IT team make the token themselves.
- [Enterprise SSO](sso.md): domain verification required by SCIM.
- [Security incident runbooks](../security/runbooks.md): rotating a compromised SCIM token.
