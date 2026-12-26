# Self-service SSO setup portal

The `ssoSetup` plugin gives an organization admin a setup link to send to their IT team. IT opens
your setup page with that link and, without an account in your app, verifies the company's email
domain, connects its identity provider with OpenID Connect and makes a SCIM token. No connection or
token IT makes works until an admin of the organization approves it, so a leaked link can prepare
them but never switch them on.

```ts
import { createAuth } from '@authward/core'
import { organization, scim, sso, ssoSetup } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [
    organization(),
    sso(),
    scim(),
    ssoSetup({ portalURL: 'https://your-app.com/sso-setup', issuerHosts: ['okta.com'] }),
  ],
})
```

`ssoSetup` needs `organization` and `sso`. SCIM tokens also need `scim`.
Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds an `ssoSetupLink` table.

The portal can't set up [SAML](saml.md) connections: make those from your own admin screens. You
build the setup page yourself, with the [portal routes](#portal-routes).

## How it works

1. An admin of the organization makes a link. They get the link once; only its hash is stored.
2. They send it to their IT team. The token travels after `#` in the URL, so it never reaches
   server logs or `Referer` headers. Your setup page reads it and sends it as
   `Authorization: Bearer <token>`.
3. IT claims and verifies the domain, adds a connection and makes SCIM tokens. Connections are
   created switched off, and SCIM tokens are created expired. A domain counts as verified at once,
   because DNS proves it.
4. IT presses Finish, or the link expires. The link stops working; the work waits.
5. An admin reviews and approves. While the link still works, approving answers
   `SSO_SETUP_NOT_FINISHED`, so nobody can swap the setup after the review. Connections switch on and
   SCIM tokens get their real expiry.

## Options

| Option          | Default              | What it does                                                        |
| --------------- | -------------------- | ------------------------------------------------------------------- |
| `adminRoles`    | `['owner', 'admin']` | Roles that may make, list and revoke links                          |
| `approverRoles` | `['owner']`          | Roles that may approve. See the note below                          |
| `linkLifetime`  | 3 days               | Seconds a link works, from 1 hour to 14 days                        |
| `portalURL`     | none                 | Your setup page. When set, new links come back with a ready URL     |
| `issuerHosts`   | none                 | Identity provider hosts a connection may use, with their subdomains |

A new connection can sign in as anyone on the organization's domains, owners included, so think twice
before you add a role to `approverRoles`.

`portalURL` must be `https`, except for `localhost` while you develop, and has no query or `#`.

## Admin routes

These need a signed-in member with one of `adminRoles`, or `approverRoles` to approve. The
organization's own security settings (two-factor, IP allow-list) apply first.

| Route                      | Method | What it does                                           |
| -------------------------- | ------ | ------------------------------------------------------ |
| `/sso-setup/links`         | POST   | Makes a link. Up to 3 live links per organization      |
| `/sso-setup/links`         | GET    | The organization's links, newest first, without tokens |
| `/sso-setup/links/approve` | POST   | Switches on what the link made and clears its list     |
| `/sso-setup/links/revoke`  | POST   | Deletes the link. It stops at once                     |

```ts
const response = await fetch('/api/auth/sso-setup/links', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ organizationId }),
})
const { token, url, link } = await response.json()
// Show `url` (or `token`) once. Only its hash is stored.
```

When IT has finished, list the links. Each has the `connectionIds` and `scimTokenIds` it made: show
them to the admin, with details from `auth.api.listSsoConnections` and `auth.api.listScimTokens`.
Then approve the link by its id:

```ts
await fetch('/api/auth/sso-setup/links/approve', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ organizationId, id: link.id }),
})
```

Revoking a link deletes it with its list, so what it made can't be approved any more. Those
connections stay off and those tokens stay expired until you change or delete them with the `sso`
and `scim` server routes.

## Portal routes

Every portal route needs the link in the `Authorization` header and answers with
`Cache-Control: no-store` and `Referrer-Policy: no-referrer`.

| Route                                  | Method | What it does                                              |
| -------------------------------------- | ------ | --------------------------------------------------------- |
| `/sso-setup/portal`                    | GET    | The organization, domains, connections and values for IT  |
| `/sso-setup/portal/domains`            | POST   | Claims a domain and returns the TXT record to publish     |
| `/sso-setup/portal/domains/verify`     | POST   | Checks the TXT record                                     |
| `/sso-setup/portal/connections`        | POST   | Adds a connection, switched off                           |
| `/sso-setup/portal/connections/update` | POST   | Changes a connection this link made, while it still waits |
| `/sso-setup/portal/scim-tokens`        | POST   | Makes a SCIM token, expired until approval. Shown once    |
| `/sso-setup/portal/finish`             | POST   | Stops the link. What it made still waits for approval     |

On your setup page, read the token from the URL and send it with every call:

```ts
const token = new URLSearchParams(location.hash.slice(1)).get('token')
const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json' }

const portal = await fetch('/api/auth/sso-setup/portal', { headers })
const { organization, domains, connections, redirectURIBase, scimBaseURL } = await portal.json()

await fetch('/api/auth/sso-setup/portal/domains', {
  method: 'POST',
  headers,
  body: JSON.stringify({ domain: 'acme.com' }),
})
```

The portal answer gives IT the redirect URI base (add the connection's `providerId`) and the SCIM
base URL, so the [identity provider guides](../guides/identity-providers/README.md) work as they
are. A connection takes the [same fields](sso.md#connection-fields) as in `sso`, except `enabled` and
`trustUnverifiedEmail`, which are ignored here.

## Security

- **Two people.** IT prepares, an admin approves. The portal can't delete anything, switch a
  connection on, or touch a connection it didn't make.
- **One organization.** The organization comes from the link. Any `organizationId` in the body is
  ignored, and every limit and check of the `sso` and `scim` plugins still applies.
- **Short-lived links.** 256-bit random tokens with the `agsetup_` prefix, stored as SHA-256 hashes.
  A link expires, can be revoked or finished, and stops when the admin who made it loses the admin
  role. Every bad link gets the same 401.
- **No internal fetches.** A connection's issuer must be `https` on the default port, with a public
  host name: no IP addresses, `localhost`, `*.internal` or `*.local`. Set `issuerHosts` to allow
  only the providers you support. The `sso` plugin also looks the host up and refuses one that
  points at a private address. An address can change after that, so run the server where it can't
  reach internal services.
- **Rate limits.** 10 requests a minute on the admin routes and 60 a minute on the portal routes.
- **Audit.** Every step is an event: `sso-setup.link-created`, `sso-setup.domain-claimed`,
  `sso-setup.domain-verified`, `sso-setup.connection-created`, `sso-setup.connection-updated`,
  `sso-setup.scim-token-created`, `sso-setup.finished`, `sso-setup.approved` and
  `sso-setup.link-revoked`.

## Errors

| Code                           | Status | When                                            |
| ------------------------------ | ------ | ----------------------------------------------- |
| `SSO_SETUP_UNAUTHORIZED`       | 401    | The link is missing, wrong, expired or stopped  |
| `SSO_SETUP_FORBIDDEN`          | 403    | The member isn't an admin                       |
| `SSO_SETUP_NOT_FOUND`          | 404    | The link or connection isn't this link's        |
| `SSO_SETUP_ISSUER_NOT_ALLOWED` | 400    | The issuer is private, not https or not allowed |
| `SSO_SETUP_LIMIT_REACHED`      | 400    | The organization already has 3 live links       |
| `SSO_SETUP_NOT_FINISHED`       | 409    | The link still works. Finish it first           |

## Related pages

- [Enterprise SSO](sso.md): OIDC connections and domain verification
- [SAML 2.0 SSO](saml.md): SAML connections managed through the setup portal
- [SCIM user provisioning](scim.md): directory tokens issued through the setup portal
- [Identity provider guides](../guides/identity-providers/README.md): Okta, Entra ID, Google Workspace and more
