# Build a multi-tenant SaaS

This guide sets up an app where each customer is an organization, and each customer's data stays
theirs. You need a working `createAuth` with a database, a [client](../api/client.md) and a way to
send email.

## 1. Add the plugin

```ts
import { createAuth } from '@authward/core'
import { invitationEmail, organization } from '@authward/plugins'

export const auth = createAuth({
  // ...
  baseURL: 'https://app.example.com',
  advanced: { ipAddressHeaders: ['cf-connecting-ip'] }, // your host's real IP header
  plugins: [
    organization({
      sendInvitationEmail: async (data) =>
        mailer.send({ to: data.email, ...invitationEmail(data) }),
      invitationURL: '/invite',
    }),
  ],
})
```

Set `baseURL` so invitation links always point at your app, whatever host a request claims.
Then [create the plugin's tables](../api/cli.md#generate).

In the browser, a user creates an organization and opens it. The session remembers which one is open:

```ts
import { createAuthClient } from '@authward/client'
import { organizationClient } from '@authward/plugins/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({ plugins: [organizationClient()] })

const { data } = await authClient.organization.create({ name: 'Acme', slug: 'acme' })
if (data) await authClient.organization.setActive({ organizationId: data.organization.id })
await authClient.organization.inviteMember({ email: 'bob@example.com', role: 'member' })
```

The [prebuilt screens](../api/ui.md#organizations-members-and-api-keys) do this for you.

## 2. Scope your own tables

Put an `organizationId` on every table you add, and read it from the session's open
organization, never from the request body:

```ts
const member = await auth.api.getActiveMember({ headers: request.headers })
const projects = await db.project.findMany({ where: { organizationId: member.organizationId } })
```

`getActiveMember` fails when nothing is open, when the person isn't a member, or when the
organization's security settings refuse them, so a missing check fails closed.

## 3. Check permissions before writes

`project` is a resource of your own: [define it](roles-and-permissions.md#your-own-resources) first.

```ts
const { success } = await auth.api.hasPermission({
  headers: request.headers,
  body: { permission: 'project:delete' },
})
if (!success) return new Response('Forbidden', { status: 403 })
```

Look up the row with both its id and the organization id. A row from another organization
should read as "not found", the same as Authward's own routes.

## 4. The accept page

The invitation email links to `invitationURL` with `?invitationId=` added:

```ts
const invitationId = new URL(location.href).searchParams.get('invitationId') ?? ''
const { data } = await authClient.organization.getInvitation({ query: { invitationId } })
// Show data.organizationName and data.inviterEmail, then:
await authClient.organization.acceptInvitation({ invitationId })
```

The invitee must be signed in with the invited email, and by default must have verified it.

## 5. Company domains

```ts
await auth.api.setOrganizationSettings({ body: { organizationId, autoJoinDomain: 'acme.com' } })
```

People with a verified `@acme.com` email join as `autoJoinRole` when they sign in or verify.
Only your server can set this, so nobody can claim a domain from the browser. Check that the customer
owns the domain before you set it.

Someone who was removed, or left, doesn't come back this way until they are invited again.

## 6. Stricter organizations

Per organization you can require two-factor sign-in, an IP allow-list and a maximum session
age. See [security settings](../api/organization.md#security-settings-per-organization).

## Check it

Sign in as a user of one organization and ask for a project of another by its id. The answer must be
"not found".

## Related pages

- [Organizations, teams and permissions](../api/organization.md): every option and route
- [Enterprise SSO](../api/sso.md) and [SCIM](../api/scim.md): for customers with their own directory
- [Billing with Stripe](../api/stripe.md): plans and seats per organization
