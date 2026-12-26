# SAML single sign-on

The `saml` plugin, from `@authward/saml`, signs people in through their company's identity
provider with SAML 2.0. Use it when the provider speaks SAML rather than OpenID Connect, or
when the customer's IT team asks for SAML. It works with Okta, Microsoft Entra ID, Google
Workspace, ADFS, PingFederate, OneLogin, JumpCloud and any provider that signs its assertions.

```bash
pnpm add @authward/saml
```

```ts
import { createAuth } from '@authward/core'
import { organization, sso } from '@authward/plugins'
import { saml } from '@authward/saml'

export const auth = createAuth({
  // ...
  plugins: [organization(), sso(), saml({ assignableRoles: ['member', 'admin'] })],
})
```

`saml` needs two other plugins: `organization`, because every connection belongs to an
organization, and `sso`, because a connection may only sign in people whose email is on a domain
the organization verified with `sso`'s DNS check. Verify the domain once and both OpenID Connect
and SAML connections use it.

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds the `samlConnection` and
`samlSession` tables.

## Set it up for a customer

The setup routes are **server only**. Call them through `auth.api` from your own admin screens,
after you have checked that the person may manage that organization.

```ts
// 1. Verify the domain with sso. The customer publishes `record` between the two calls.
const { record } = await auth.api.createSsoDomain({ body: { organizationId, domain: 'acme.com' } })
await auth.api.verifySsoDomain({ body: { organizationId, domain: 'acme.com' } })

// 2. Read the customer's identity provider metadata, if they sent the XML file.
const parsed = await auth.api.parseSamlMetadata({ body: { xml } })
// { idpEntityId, idpSsoUrl, idpSsoBinding, signRequests, idpSloUrl, idpCertificates }

// 3. Connect it.
await auth.api.createSamlConnection({
  body: {
    organizationId,
    providerId: 'acme',
    name: 'Acme Okta',
    ...parsed,
    attributeMapping: { groups: 'groups', name: 'displayName' },
    roleMapping: { 'Authward Admins': 'admin' },
  },
})
```

Give the customer's IT team these two values. Both end in the connection's `providerId`:

| Value                                       | Example                                            |
| ------------------------------------------- | -------------------------------------------------- |
| Assertion consumer service (ACS) URL        | `https://your-app.com/api/auth/saml/acs/acme`      |
| Entity ID (audience), also the metadata URL | `https://your-app.com/api/auth/saml/metadata/acme` |

Most identity providers can also read both from the metadata URL.

## Sign in

```ts
import { createAuthClient } from '@authward/client'
import { samlClient } from '@authward/saml/client'
import type { auth } from './auth'

const authClient = createAuthClient<typeof auth>({ plugins: [samlClient()] })
await authClient.signIn.saml({
  email: 'ada@acme.com', // or organizationSlug: 'acme', or providerId: 'acme'
  callbackURL: '/dashboard',
  newUserCallbackURL: '/welcome',
  errorCallbackURL: '/sign-in',
})
```

The client follows the returned URL to the identity provider. Pass `disableRedirect: true` to
get `{ url }` and follow it yourself. After the person signs in there, the identity provider posts
its response to the ACS URL. Authward checks it, then sends the browser on to your
`callbackURL`. On failure the browser goes to `errorCallbackURL` (or `callbackURL`) with
`?error=` and a lower-case code, such as `saml_email_not_allowed`.

People are created at first sign-in, with their email marked verified, and join the organization
with the role their groups map to. Later sign-ins change a role only when the connection maps groups
and the assertion has the groups attribute; otherwise roles set in your app stay. They then go
through the usual [sign-in checks](plugins.md#sign-in-checks), so two-factor and risk checks still
apply.

## Connections

| Field                | What it is                                                                          |
| -------------------- | ----------------------------------------------------------------------------------- |
| `providerId`         | Your name for the connection, in its URLs. Lowercase letters, digits and dashes.    |
| `idpEntityId`        | The identity provider's entity ID (its issuer).                                     |
| `idpSsoUrl`          | Its sign-in URL. Must be `https`.                                                   |
| `idpSsoBinding`      | `'redirect'` (default) or `'post'`, for providers that take only forms.             |
| `signRequests`       | Sign sign-in requests. Needs `signingKeys`. Default `false`.                        |
| `idpSloUrl`          | Its HTTP-Redirect single logout URL. Default none.                                  |
| `idpCertificates`    | Its signing certificates, PEM or bare base64. One to four, so you can rotate.       |
| `spEntityId`         | Your entity ID, if the customer needs a set value. Default: the metadata URL.       |
| `nameIdFormat`       | The NameID format to ask for, such as `…:nameid-format:emailAddress`.               |
| `attributeMapping`   | Attribute names for `email`, `name`, `groups` and `subject`, when not the defaults. |
| `roleMapping`        | Group name to role. Only groups listed here are read.                               |
| `defaultRole`        | The role for people whose groups map to none. Default: the plugin's `defaultRole`.  |
| `allowIdpInitiated`  | Accept sign-ins started from the identity provider's app list. Default `false`.     |
| `idpInitiatedURL`    | Where such a sign-in lands: a path or a trusted URL. Default `/`.                   |
| `relayStateAsURL`    | Let the provider choose the landing page with `RelayState`. Default `false`.        |
| `wantResponseSigned` | Also require the whole response to be signed. Default `false`.                      |
| `enabled`            | Turn the connection off without deleting it. Default `true`.                        |

The routes are `createSamlConnection`, `updateSamlConnection`, `listSamlConnections`,
`deleteSamlConnection` and `parseSamlMetadata`. Each connection in an answer also carries
`certificatesExpireAt`, so your admin screen can warn before a certificate runs out.

Without an `email` mapping, the email comes from the NameID when it is an email, then from the
common attributes (`email`, `mail` and the Microsoft and OID names). The user ID at the identity
provider is the NameID, or the `subject` attribute if you map one. A transient NameID is refused,
because it changes at every sign-in.

### Rotating a certificate

1. Add the new certificate next to the old one: `idpCertificates: [oldCert, newCert]`.
2. The customer switches their identity provider to the new one.
3. Remove the old certificate.

Changing `idpEntityId` points the connection at a different identity provider, so Authward
drops the account links made through the old one. Users keep their other ways to sign in.

## Signed requests

Some providers, often ADFS and Shibboleth, accept only signed sign-in requests. Make an RSA key and
a self-signed certificate once and give them to the plugin:

```sh
openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=your-app.com" -keyout sp.key -out sp.crt
```

```ts
saml({ signingKeys: [{ privateKey: process.env.SAML_KEY!, certificate: process.env.SAML_CERT! }] })
```

The first key signs. The certificates of all keys are in the metadata, so to rotate: add the new key
last, wait until customers have read the metadata again, move it to the front, then drop the old one.
Metadata with `WantAuthnRequestsSigned` turns `signRequests` on, and without a key such a connection
is refused with `SAML_SIGNING_KEY_REQUIRED` when you save it, not at someone's sign-in.

## Single logout

Give the provider's logout URL as `idpSloUrl` and tell the customer yours:
`https://your-app.com/api/auth/saml/slo/acme`. It takes the HTTP-Redirect and HTTP-POST bindings.

```ts
await authClient.saml.logout({ callbackURL: '/signed-out' })
```

`POST /saml/logout` ends the session here at once, then sends the browser to the provider to sign out
there, and back to `callbackURL`. Without `idpSloUrl`, or without `signingKeys`, it only signs out
here. When the user signs out at the provider, its request ends the sessions here that it names, in
any browser. Sessions that started before `idpSloUrl` was set are not known to the provider's logout.

A logout message must be signed with SHA-256 or stronger, come from the connection's provider, name
your logout URL as its `Destination`, be fresh, and works once. Anything else changes nothing and
sends `saml.logout-rejected`. The answers to the provider go to `idpSloUrl` in the URL.

## Options

| Option               | Default               | What it does                                                  |
| -------------------- | --------------------- | ------------------------------------------------------------- |
| `assignableRoles`    | `['member', 'admin']` | Roles a connection may map groups to. `owner` only if listed. |
| `defaultRole`        | `'member'`            | Role for people whose groups map to none.                     |
| `disableSignUp`      | `false`               | Only sign in people who already have an account.              |
| `maximumConnections` | `5`                   | Connections per organization.                                 |
| `membershipLimit`    | the organization's    | Most members an organization may reach through sign-in.       |
| `signingKeys`        | none                  | Up to 3 `{ privateKey, certificate }` pairs, in PEM.          |
| `clockSkew`          | `60`                  | Seconds of clock difference to allow, up to 300.              |
| `maxAssertionAge`    | `600`                 | Oldest assertion to accept, in seconds, from 60 to 3600.      |

## Security

- **Signed assertions only.** The assertion itself must be signed by one of the connection's
  certificates. A signature on the response alone is not enough, because only the signed
  assertion is ever read. SHA-1 signatures and digests are refused.
- **Signature wrapping.** Extra or nested assertions are refused, so an unsigned assertion can't
  ride along with a signed one.
- **Issuer, audience, recipient and time.** The issuer must be the connection's entity ID, the
  audience must be yours, and the assertion must be inside its validity window and not older
  than `maxAssertionAge`. A bearer confirmation must name this connection's ACS URL as its
  `Recipient`, and the response's `Destination` must be that URL too, so an assertion for your
  staging app can't be used in production. A signed response must have a `Destination`.
- **Replay.** Each sign-in request is answered once, and each assertion ID is accepted once.
- **Bound to the browser.** The request ID and a random relay value are kept in an encrypted
  cookie. An answer to a request is only accepted in the browser that made it, which stops an
  attacker from signing a victim into the attacker's account.
- **IdP-initiated sign-in is off by default.** Such a sign-in answers no request, so it can't be
  bound to a browser. Turn it on only when the customer needs their app tile.
- **Domains.** The email must be on a domain the connection's organization verified, so a
  customer's identity provider can't sign in people from another company.
- **No details in errors.** The browser only sees a code such as `saml_invalid_response`. The
  reason a response was refused goes to the server log.
- **XML.** DOCTYPEs and entities are refused before parsing, in responses and in metadata.
  Encrypted assertions are not supported, and are refused.
- **Limits.** 120 sign-in starts and 300 answers a minute per IP address, since a whole office can
  share one. Over it, a browser gets the error page.

## Events

`saml.sign-in`, `saml.response-rejected`, `saml.logout`, `saml.logout-rejected`,
`saml.connection-created`, `saml.connection-updated` and `saml.connection-deleted`, all sent to
`onEvent` and to the audit log and webhooks plugins.

## Error codes

| Code                          | Status | Meaning                                                         |
| ----------------------------- | ------ | --------------------------------------------------------------- |
| `SAML_NOT_FOUND`              | 404    | No such connection, or it is turned off.                        |
| `SAML_CHOOSE_CONNECTION`      | 400    | The organization has several connections. Pass `providerId`.    |
| `SAML_PROVIDER_TAKEN`         | 409    | Another connection has that `providerId`.                       |
| `SAML_LIMIT_REACHED`          | 400    | The organization has `maximumConnections` already.              |
| `SAML_INVALID_ROLE`           | 400    | A mapped role is not in `assignableRoles`.                      |
| `SAML_INVALID_CERTIFICATE`    | 400    | A certificate could not be read.                                |
| `SAML_INVALID_METADATA`       | 400    | The metadata XML could not be read or is unsafe.                |
| `SAML_INVALID_RESPONSE`       | 400    | The response failed a check. The server log says which.         |
| `SAML_REQUEST_MISMATCH`       | 400    | The answer was for a request made in another browser.           |
| `SAML_IDP_INITIATED_DISABLED` | 400    | IdP-initiated sign-in is off for this connection.               |
| `SAML_NO_SUBJECT`             | 400    | The assertion had no stable user ID.                            |
| `SAML_INVALID_LOGOUT`         | 400    | A logout message failed a check. The server log says which.     |
| `SAML_SIGNING_KEY_REQUIRED`   | 400    | The provider wants signed requests and there is no key.         |
| `SAML_EMAIL_NOT_ALLOWED`      | 403    | The email is not on one of the organization's verified domains. |

## Related pages

- [Enterprise SSO](sso.md) verifies domains, and can [require SSO](sso.md#require-sso) for them.
- [SCIM](scim.md) adds and removes people from the customer's directory.
- [Set up SSO and SCIM](../guides/identity-providers/README.md) has steps for each identity provider.
