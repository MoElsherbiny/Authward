# Enterprise SSO

The `sso` plugin signs people in through their company's own identity provider with OpenID
Connect. It works with Okta, Microsoft Entra ID, Google Workspace, Auth0, Keycloak, OneLogin,
JumpCloud and any other provider that publishes an OpenID configuration.

An organization first proves it owns its email domain with a DNS TXT record. Then it connects its
identity provider. From then on, anyone with an email on that domain can sign in through it. They
are created at first sign-in, and they join the organization with a role mapped from their groups.

```ts
import { createAuth } from '@authward/core'
import { organization, sso } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [organization(), sso({ assignableRoles: ['member', 'admin'], membershipLimit: 500 })],
})
```

`sso` needs the [`organization`](organization.md) plugin, because every connection belongs to an
organization. Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds
the `ssoDomain`, `ssoConnection` and `ssoSession` tables.

## Set it up for a customer

The setup routes are **server only**. Call them through `auth.api` from your own admin screens,
after you have checked that the person may manage that organization.

```ts
// 1. Claim the domain and show the customer the TXT record to publish.
const { record } = await auth.api.createSsoDomain({ body: { organizationId, domain: 'acme.com' } })
// record: { type: 'TXT', name: '_authward-verification.acme.com', value: 'authward-verification=…' }

// 2. Once they have published it, check it.
await auth.api.verifySsoDomain({ body: { organizationId, domain: 'acme.com' } })

// 3. Connect their identity provider.
await auth.api.createSsoConnection({
  body: {
    organizationId,
    providerId: 'acme',
    name: 'Acme Okta',
    issuer: 'https://acme.okta.com',
    clientId: '0oa…',
    clientSecret: '…',
    groupsClaim: 'groups',
    roleMapping: { 'Authward Admins': 'admin' },
  },
})
```

The customer registers this redirect URI at their identity provider:
`https://your-app.com/api/auth/sso/callback/acme`, ending in the connection's `providerId`.

### Connection fields

| Field                  | What it is                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| `providerId`           | Your name for the connection, in its URLs. Lowercase letters, digits and dashes              |
| `name`                 | A name for people, such as `Acme Okta`                                                       |
| `issuer`               | The identity provider's issuer, an `https` URL                                               |
| `clientId`             | From the app the customer made at their identity provider                                    |
| `clientSecret`         | Its secret. `null` for a client without one                                                  |
| `scopes`               | Scopes to ask for besides `openid`, `email` and `profile`                                    |
| `groupsClaim`          | The claim that lists the user's groups. See [Roles from groups](#roles-from-groups)          |
| `roleMapping`          | Group to role, at most 100                                                                   |
| `defaultRole`          | The role when no group matches. Default: the plugin's `defaultRole`                          |
| `tokenAuth`            | `'basic'` or `'post'`: how the secret is sent. Default: what the issuer's configuration says |
| `trustUnverifiedEmail` | Accept `email_verified: false`. Default `false`. See [the risk](#how-it-keeps-tenants-apart) |
| `enabled`              | Turn the connection off without deleting it. Default `true`                                  |

### Routes

| Route                           | What it does                                                   |
| ------------------------------- | -------------------------------------------------------------- |
| `createSsoDomain`               | Claims a domain and answers the TXT record to publish          |
| `verifySsoDomain`               | Looks up the TXT record and marks the domain verified          |
| `recheckSsoDomains`             | Looks verified domains up again. Run it daily                  |
| `listSsoDomains`                | An organization's domains and their records                    |
| `deleteSsoDomain`               | Removes a domain. Its users can no longer sign in through SSO  |
| `createSsoConnection`           | Reads the issuer's OpenID configuration and saves a connection |
| `updateSsoConnection`           | Changes a connection. Leave out what stays the same            |
| `listSsoConnections`            | An organization's connections, without their secrets           |
| `deleteSsoConnection`           | Removes a connection and every account link to it              |
| `POST /sign-in/sso`             | Starts a sign-in (public, rate limited)                        |
| `GET /sso/callback/:providerId` | Where the identity provider sends the user back                |

## Sign in

```ts
const { data } = await authClient.signIn.sso({ email: 'ada@acme.com', callbackURL: '/dashboard' })
// The client follows data.url to the identity provider.
```

Send one of `email`, `organizationSlug` or `providerId`. An email finds the organization that
verified its domain. If that organization has more than one connection, you get
`SSO_CHOOSE_CONNECTION` and pass `providerId` as well. `callbackURL`, `errorCallbackURL` and
`newUserCallbackURL` are checked like every other redirect. Errors come back to `errorCallbackURL`
as `?error=` and a lower-case code, such as `sso_email_not_allowed`.

## Roles from groups

Set `groupsClaim` to the claim that lists the user's groups (often `groups`), and `roleMapping`
from group to role. It is read from the ID token, or from userinfo when the token leaves it out.
At every sign-in the first rule of the mapping whose group the user is in wins, then the
connection's `defaultRole`, then the plugin's. When the order matters and a group's name is a
number, pass a list: `[{ group: '20', role: 'admin' }, { group: '10', role: 'member' }]`.

Roles follow the groups only when the connection has a mapping and the provider sent the claim. A
connection with no mapping gives a role to new members and never changes it again, so roles set in
your app stay. When a mapped provider sends no groups at all, roles stay as they are and
`sso.groups-missing` is sent. An owner's role is never changed. A mapping can only give roles in
`assignableRoles`, which leaves out `owner` unless you list it, so an identity provider can never
make someone an owner.

## Require SSO

An organization with a verified domain and a working connection (OpenID Connect or SAML) can make
it the only way in:

```ts
await authClient.organization.update({ organizationId, data: { settings: { requireSso: true } } })
```

- Everyone whose email is on one of its verified domains gets `SSO_REQUIRED` at every other sign-in
  method: passwords, magic links, codes, passkeys, social sign-in, and sign-up by email or username.
- The organization opens only for sessions that came from its own identity provider. Others,
  such as sessions from before, get `ORGANIZATION_SSO_REQUIRED` and sign in again. End old
  sessions yourself if they must not reach the rest of your app.
- **Break-glass:** owners can still sign in another way, so a broken connection can be fixed. Each
  time sends `sso.bypassed-by-owner`. Give owners a second factor.
- Members with an email elsewhere, such as contractors, are not affected: they have no account at
  that identity provider.
- API keys and tokens already issued keep working.

## Domains change hands

Run this once a day, on a schedule:

```ts
let result = await auth.api.recheckSsoDomains({ body: {} })
while (result.more) result = await auth.api.recheckSsoDomains({ body: {} })
```

When the TXT record of a verified domain is gone, `sso.domain-record-missing` is sent; tell the
customer to leave the record in place. After `domainGracePeriod` days without it the domain stops
working for SSO, SAML and SCIM until it is verified again (`sso.domain-suspended`). A failed DNS
lookup never counts. An organization that publishes its own record takes the domain over with
`verifySsoDomain`, once the old organization's record is gone.

## Options

| Option               | Default               | What it does                                             |
| -------------------- | --------------------- | -------------------------------------------------------- |
| `defaultRole`        | `'member'`            | Role when no group matches                               |
| `assignableRoles`    | `['member', 'admin']` | The roles a connection may give                          |
| `disableSignUp`      | `false`               | Only existing users may sign in                          |
| `maximumConnections` | `5`                   | Connections per organization, 1 to 50                    |
| `maximumDomains`     | `20`                  | Domains per organization, 1 to 200                       |
| `membershipLimit`    | the organization's    | New members stop there, with `organization.join-skipped` |
| `domainGracePeriod`  | `7`                   | Days a domain works after its record is gone, 1 to 90    |
| `resolveTxt`         | DNS over HTTPS        | Your own TXT lookup, for tests or a private resolver     |
| `resolveHost`        | DNS over HTTPS        | Looks up the issuer's hosts. `null` skips the check      |

## How it keeps tenants apart

- A provider speaks only for the domains its own organization verified. An email on any other
  domain is refused with `SSO_EMAIL_NOT_ALLOWED`, even if the provider vouches for it.
- A domain one organization verified, and still proves in DNS, can't be verified by another.
- An account someone signed up for in advance, without verifying the email, goes to the person the
  provider vouches for. Its password, passkeys, linked accounts and sessions are removed first.
- A provider that says `email_verified: false` is refused with `SSO_EMAIL_NOT_VERIFIED`. Set
  `trustUnverifiedEmail` on the connection only for a provider that always sends false.
- Accounts are keyed by the connection's row id, so deleting a connection and reusing its
  `providerId` can't reach the old accounts. Changing a connection's issuer drops its links too.
- The client secret goes to the token endpoint the way the issuer's OpenID configuration asks, or as
  the connection's `tokenAuth` (`'basic'` or `'post'`) says.
- The client secret is sealed with your secret before it is stored, and no route returns it.
- The issuer, and the token, keys and userinfo addresses it lists, must be public `https` hosts.
  Each is looked up before the server fetches it, and one that points at a private address is
  refused.
- ID tokens are required: the issuer must list `jwks_uri`, and tokens are checked for signature,
  issuer, audience, expiry and the nonce. PKCE (S256) and single-use state bound to the browser
  are always on.

## Events

`sso.sign-in`, `sso.bypassed-by-owner`, `sso.groups-missing`, `sso.domain-verified`,
`sso.domain-record-missing`, `sso.domain-suspended`, `sso.domain-removed`, `sso.connection-created`,
`sso.connection-updated` and `sso.connection-deleted`. [Error codes](../reference/errors.md)
explains the `SSO_*` codes.

## Guides for each identity provider

[Set up SSO and SCIM](../guides/identity-providers/README.md) has a page for Okta, Microsoft Entra
ID, Google Workspace, OneLogin, JumpCloud, Keycloak and Auth0, and the
[enterprise readiness checklist](../guides/enterprise-readiness.md) covers what security teams ask.

## Related plugins

For SAML identity providers, add the [`saml` plugin](saml.md), which uses the same verified domains.
Provisioning is in the [`scim` plugin](scim.md). To let a customer's IT team set up their own
connection, add the [setup portal](sso-setup.md); otherwise keep the setup routes behind your own
admin checks.

If you let customer admins type their own issuer, your server fetches that URL. The host check above
stops the plain cases, but an address can change after it was looked up, so also run the server
where it can't reach internal services.
