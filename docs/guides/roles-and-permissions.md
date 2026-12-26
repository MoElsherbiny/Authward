# Roles and permissions

This guide shows how to decide what each member of an organization may do, with the
[`organization` plugin](../api/organization.md). For your own support team, the `admin` plugin has
[roles of its own](../api/admin.md#roles-and-permissions).

Authward checks permissions as `resource:action` pairs, such as `member:delete`. A role is a
list of pairs it grants. A check passes only when one of the member's roles grants every pair
asked for; anything not granted is denied.

## Built-in roles

| Permission            | owner | admin | member |
| --------------------- | :---: | :---: | :----: |
| `organization:update` |  yes  |  yes  |        |
| `organization:delete` |  yes  |       |        |
| `member:*`            |  yes  |  yes  |        |
| `invitation:*`        |  yes  |  yes  |        |
| `team:*`              |  yes  |  yes  |        |
| `role:*`              |  yes  |  yes  |        |
| `relation:*`          |  yes  |  yes  |        |
| `api-key:*`           |  yes  |  yes  |        |

Relations are written from your server, so no built-in route checks `relation:*`: it is there for your
own routes. `api-key:*` covers the organization's [API keys](../api/api-key.md).

Members can read the organization, its members, teams and roles. Only owners can make or change
owners, and an organization always keeps at least one owner.

## Your own resources

```ts
import { createAccessControl, defaultStatements } from '@authward/plugins'

export const ac = createAccessControl({
  ...defaultStatements,
  project: ['create', 'update', 'delete'],
  billing: ['view', 'manage'],
})

export const roles = {
  owner: ac.newRole({
    ...defaultStatements,
    project: ['create', 'update', 'delete'],
    billing: ['view', 'manage'],
  }),
  admin: ac.newRole({
    member: ['create', 'update', 'delete'],
    project: ['create', 'update'],
    billing: ['view'],
  }),
  member: ac.newRole({ project: ['create'] }),
}
```

`newRole` refuses a pair that isn't in the statements, so a typo fails at start-up, not when
someone is refused. Role names use letters, digits, dashes and underscores. Keep `ac` and
`roles` in a file both your server and your client import, and pass them to the plugin:

```ts
organization({ accessControl: ac, roles })
```

`roles` replaces the built-in ones. In this example an admin can no longer invite people or manage
teams, because the role doesn't list those pairs. Add them back if your admins need them.

## Check on the server

```ts
const { success } = await auth.api.hasPermission({
  headers: request.headers,
  body: { permission: { project: ['delete'] } },
})
if (!success) return new Response('Forbidden', { status: 403 })
```

`'project:delete'` is a shorter way to write the same permission. The check is about the organization
the session has open.

Over HTTP, `authClient.organization.hasPermission({ permission: 'project:delete' })` asks the
server, which also counts custom roles made at runtime.

## Check in the browser

```ts
import { hasPermission } from '@authward/plugins/client'
import { roles } from './permissions'

const canDelete = hasPermission({
  roles: member.role,
  permission: 'project:delete',
  roleMap: roles,
})
```

This gives the same answer as the server for every role defined in code, with no request. Use
it to show or hide buttons; the server still checks every request.

## Custom roles at runtime

Admins can make roles for their own organization:

```ts
await authClient.organization.createRole({
  role: 'recruiter',
  permission: { invitation: ['create'] },
})
await authClient.organization.listRoles()
await authClient.organization.deleteRole({ role: 'recruiter' })
```

A custom role can only grant pairs from `accessControl`, and only pairs the person creating it
holds, so nobody can make a role stronger than their own. A role still held by a member can't
be deleted. Built-in names can't be reused.

## Several roles

A member's role can be a list, such as `admin,billing`. A pair is allowed when any of the roles
grants it.
