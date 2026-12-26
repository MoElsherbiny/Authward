# Organizations, teams and permissions

`organization()` from `@authward/plugins` turns an app into a multi-tenant one. People
create organizations, invite others by email, group them into teams, and get roles that decide
what they may do. The same permission check runs on your server and in the browser.

```ts
import { createAuth } from '@authward/core'
import { invitationEmail, organization } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [
    organization({
      sendInvitationEmail: async (data) => {
        const { subject, text, html } = invitationEmail(data, { appName: 'Acme' })
        await mailer.send({ to: data.email, subject, text, html })
      },
    }),
  ],
})
```

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds the `organization`, `member`,
`membershipExclusion`, `invitation`, `team`, `teamMember`, `organizationRole`, `relationship` and
`activeOrganization` tables.

For a whole app built on it, see [Build a multi-tenant SaaS](../guides/multi-tenant-saas.md).

## Options

| Option                                 | Default              | What it does                                              |
| -------------------------------------- | -------------------- | --------------------------------------------------------- |
| `sendInvitationEmail`                  | none                 | Sends the invitation. Without it, share the link yourself |
| `invitationURL`                        | `/accept-invitation` | Your accept page; `?invitationId=…` is added              |
| `roles`                                | owner, admin, member | Roles by name, made with an access control set            |
| `accessControl`                        | built-in statements  | The statements custom roles may grant                     |
| `creatorRole`                          | `owner`              | Role of the person who creates an organization            |
| `allowUserToCreateOrganization`        | `true`               | `false`, or a function of the user                        |
| `organizationLimit`                    | 10                   | Most organizations one user can create                    |
| `membershipLimit`                      | 100                  | Most members, pending invitations included                |
| `invitationLimit`                      | 100                  | Most pending invitations                                  |
| `invitationExpiresIn`                  | 172800 (48 hours)    | Seconds an invitation works                               |
| `requireEmailVerificationOnInvitation` | `true`               | Invitees verify their email before they accept            |
| `autoJoinRole`                         | `member`             | Role for people who join through their email domain       |
| `teams`                                | on, 50 per org       | `{ enabled, maxTeams }`                                   |
| `stepUpWithin`                         | `false`              | Seconds since a second-factor check for risky actions     |
| `deleteEmptyOrganizations`             | `false`              | Delete a sole member's organization with their account    |
| `maxCustomRoles`                       | 50                   | Most custom roles per organization                        |
| `relations`                            | none                 | Which relations imply others, for relation checks         |

## In the browser

```ts
import { createAuthClient } from '@authward/client'
import { organizationClient } from '@authward/plugins/client'
import type { auth } from './auth'

const authClient = createAuthClient<typeof auth>({ plugins: [organizationClient()] })

await authClient.organization.create({ name: 'Acme', slug: 'acme' }) // also opens it
await authClient.organization.inviteMember({ email: 'bob@example.com', role: 'admin' })
await authClient.organization.listMembers({ query: { limit: 50 } })
await authClient.organization.setActive({ organizationId }) // switch to another one
```

**The open organization.** Most routes take an optional `organizationId`. Leave it out to use the
organization the session has open. Creating one opens it, unless you pass `keepCurrentActive: true`;
`setActive` opens another, and `setActive({ organizationId: null })` goes back to the personal
account. `getSession` answers it as `session.activeOrganizationId`, `null` for the personal account,
with one small query. Each session has its own open organization, and signing out forgets it.

**Lists** come a page at a time as `{ items, total, limit, offset }`: `list`, `listMembers` (also by
`search` and `role`), `listInvitations` (also by `status`) and `listTeamMembers` take `limit` (at most
200, default 100) and `offset`.

## The accept page

The invitation links to `invitationURL` with `?invitationId=…`. On that page, ask a signed-out user to
sign in or sign up with the invited email first, then:

```ts
// invitationId comes from the page's URL.
const { data } = await authClient.organization.getInvitation({ query: { invitationId } })
// Show data.organizationName, data.inviterEmail and data.role, then on a click:
await authClient.organization.acceptInvitation({ invitationId }) // joins and opens it
```

The [prebuilt UI](ui.md) has this page. To send a pending invitation again, call `inviteMember` with
`resend: true`; without it, a second one answers `ALREADY_INVITED`.

## Routes

| Route                                           | Who                                    |
| ----------------------------------------------- | -------------------------------------- |
| `create`, `list`, `setActive`, `checkSlug`      | any signed-in user                     |
| `update`                                        | `organization:update`                  |
| `delete`                                        | `organization:delete` (owners)         |
| `getFullOrganization`, `listMembers`            | members                                |
| `getActiveMember`, `leave`, `hasPermission`     | members                                |
| `removeMember`                                  | `member:delete`, or yourself           |
| `updateMemberRole`                              | `member:update`; owners only for owner |
| `inviteMember`, `listInvitations`               | `invitation:create`                    |
| `cancelInvitation`                              | `invitation:cancel`                    |
| `acceptInvitation`, `rejectInvitation`          | the invitee, signed in with that email |
| `getInvitation`                                 | the invitee, or `invitation:create`    |
| `listUserInvitations`                           | the signed-in user                     |
| `createTeam`, `updateTeam`, `removeTeam`        | `team:*`; team leads may update        |
| `addTeamMember`, `removeTeamMember`             | `team:update` or a team lead           |
| `listTeams`, `listTeamMembers`, `setActiveTeam` | members (team members for the last)    |
| `createRole`, `updateRole`, `deleteRole`        | `role:create`, `:update`, `:delete`    |
| `listRoles`                                     | members                                |
| `checkRelation`                                 | members, for themselves                |

Server only (`auth.api`, never over HTTP): `setOrganizationSettings`, `addMember`,
`transferOwnership`, `grantRelation`, `revokeRelation`, `listRelations` and `checkRelationFor`.

## How it keeps tenants apart

- Every row has its organization's id, and every query filters by it.
- A person who is not a member gets the same `ORGANIZATION_NOT_FOUND` as for an id that
  doesn't exist, so ids of other organizations reveal nothing. Teams and invitations work the
  same way.
- Access is denied unless a role grants it. Unknown role names grant nothing.
- Owners can only be changed by owners, and nobody can remove or change someone whose roles grant
  more than their own.
- The last owner can't leave, be demoted or delete their account, even when two owners act at the
  same moment (on a database with transactions). Deleting a user who is an only owner answers
  `LAST_OWNER` with the organizations in `issues`; hand them over with `transferOwnership` or
  delete them, or set `deleteEmptyOrganizations` for those with nobody else in them.
- Someone who was removed or left doesn't come back through `autoJoinDomain` or SSO. An
  invitation, `addMember` or the company directory brings them back.
- Invitations and security settings are shown only to people with `invitation:create` and
  `organization:update`.
- Deleting an organization, naming an owner and loosening security settings need a recent sign-in,
  or a second-factor check with `stepUpWithin`.
- Custom roles can't grant more than the person creating them holds.
- An invitation is worth what its sender may still give: it stops when they leave, lose
  `invitation:create` or are demoted below the role.
- With `requireEmailVerificationOnInvitation: false`, whoever has the invitation id and an account
  with that email can accept, verified or not. Unverified users never see a list of invitations.
- Invitations work once, expire, and only for the invited email, after it is verified.
  Accepting settles the invitation first, so two clicks can't add a member twice.
- Auto-join by domain is set from the server only and needs a verified email.

## Security settings per organization

```ts
await auth.api.setOrganizationSettings({
  body: {
    organizationId,
    settings: { requireTwoFactor: true, ipAllowList: ['10.0.0.0/8'], maxSessionAge: 43200 },
    autoJoinDomain: 'acme.com',
  },
})
```

| Setting            | What members need to open the organization                                               |
| ------------------ | ---------------------------------------------------------------------------------------- |
| `requireTwoFactor` | Two-factor turned on (`ORGANIZATION_TWO_FACTOR_REQUIRED`)                                |
| `ipAllowList`      | An address in one of these addresses or ranges (`ORGANIZATION_IP_NOT_ALLOWED`)           |
| `maxSessionAge`    | A sign-in no older than this many seconds (`ORGANIZATION_SESSION_TOO_OLD`)               |
| `requireSso`       | A sign-in through the company's identity provider. See [require SSO](sso.md#require-sso) |

Owners and admins can also change `settings` with `update`, but a change that would lock them
out is refused. The IP check needs `advanced.ipAddressHeaders` set for your host; with no
client IP it refuses (it fails closed).

`autoJoinDomain` adds people with a verified email on that domain, when they sign in or verify it,
with the role `autoJoinRole`. `null` turns it off.

## Roles and permissions

See [roles and permissions](../guides/roles-and-permissions.md). In short:

```ts
import { createAccessControl, defaultStatements } from '@authward/plugins'

const ac = createAccessControl({ ...defaultStatements, project: ['create', 'delete'] })
const roles = {
  owner: ac.newRole({ ...defaultStatements, project: ['create', 'delete'] }),
  admin: ac.newRole({ member: ['create', 'update', 'delete'], project: ['create'] }),
  member: ac.newRole({ project: ['create'] }),
}
organization({ accessControl: ac, roles })
```

Your `roles` replace the built-in ones, so list everything a role should still be able to do. The
`admin` above, for example, can no longer invite people.

## Relations

For "who may see this document" checks, store relation tuples and describe which relations
imply others:

```ts
organization({ relations: { document: { viewer: ['editor'], editor: ['owner'] } } })

await auth.api.grantRelation({
  body: {
    organizationId,
    objectType: 'document',
    objectId: doc.id,
    relation: 'editor',
    subjectId: userId,
  },
})
await authClient.organization.checkRelation({
  objectType: 'document',
  objectId: doc.id,
  relation: 'viewer',
})
```

A subject can be a user or a team (`subjectType: 'team'`); team members get its relations.

## Events

Changes emit `organization.*` events for the audit log:

- **Organization:** `created`, `updated`, `deleted` and `ownership-transferred`.
- **Members:** `member-added`, `member-removed`, `member-left`, `member-role-changed` and
  `join-skipped`.
- **Invitations:** `invitation-created`, `invitation-resent`, `invitation-accepted`,
  `invitation-rejected` and `invitation-canceled`.
- **Teams:** `team-created`, `team-updated`, `team-removed`, `team-member-added` and
  `team-member-removed`.
- **Roles and relations:** `role-created`, `role-updated`, `role-deleted`, `relation-granted` and
  `relation-revoked`.

A change through `auth.api.setOrganizationSettings` is an `updated` event with no user, and
`detail.via` set to `server`.

## Invitation emails

`invitationEmail(data, { appName })` returns `{ subject, text, html }`. Every value in the HTML
is escaped, so an organization named `<script>` stays text. `data` has the invitation `id`,
`email`, `role`, `organization`, `inviter`, `url` and `expiresAt`. The link alone grants
nothing: the invitee still signs in with the invited email.

## Related pages

- [Roles and permissions](../guides/roles-and-permissions.md) has the built-in roles and custom ones.
- [Enterprise SSO](sso.md) and [SCIM](scim.md) let a company bring its own accounts.
- [Error codes](../reference/errors.md) explains the codes these routes answer.
