# @authward/plugins

`@authward/plugins` holds the official Authward plugins for apps that need more than a password:
two-factor, passwordless sign-in, organizations, admin tools, API keys, enterprise single sign-on,
audit logs and more.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The
[compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/plugins @authward/core
# or
npm install @authward/plugins @authward/core
```

The browser example below also needs `@authward/client`.

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Add plugins to `createAuth`:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { auditLog, trustedDevices, twoFactor } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [
    twoFactor({ issuer: 'Acme' }),
    trustedDevices({ days: 30 }),
    auditLog({ retentionDays: 90 }),
  ],
})
```

2. Create the tables the plugins add:

```bash
npx @authward/cli generate   # Drizzle and Prisma. With Kysely, run `migrate`
```

3. Add the matching client plugins, when a plugin has one:

```ts
// auth-client.ts
import { createAuthClient } from '@authward/client'
import { auditLogClient, trustedDevicesClient, twoFactorClient } from '@authward/plugins/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({
  plugins: [twoFactorClient(), trustedDevicesClient(), auditLogClient()],
})
```

4. Handle the second step at sign-in. A user with two-factor on gets a challenge instead of a
   session:

```ts
const { data } = await authClient.signIn.email({ email, password })
if (data && 'challenge' in data) {
  await authClient.twoFactor.verify({ code, trustDevice: true })
}
```

## What's included

Import plugins from `@authward/plugins`, or import any plugin from its tree-shakeable per-plugin
subpath (`@authward/plugins/<name>`, such as `@authward/plugins/two-factor`,
`@authward/plugins/organization`, or `@authward/plugins/admin`) so bundlers include only the plugins
you use. The client plugins live in `@authward/plugins/client`.

For custom roles and permission checks, `@authward/plugins/access` exports `createAccessControl`,
`hasPermission`, `defaultAccessControl`, `ownerRole`, `adminRole`, and `memberRole`.

| Plugin                | What it adds                                                                    |
| --------------------- | ------------------------------------------------------------------------------- |
| `twoFactor`           | Authenticator apps, codes by email or text, backup codes and step-up checks     |
| `trustedDevices`      | Skips the second factor on devices the user trusts                              |
| `riskChecks`          | Scores each sign-in by new device, place and impossible travel                  |
| `captcha`             | Turnstile, hCaptcha or reCAPTCHA checks on sign-up, sign-in and password resets |
| `haveIBeenPwned`      | Refuses breached passwords. Only the start of the password's hash is sent       |
| `username`            | Sign-up and sign-in with a username                                             |
| `magicLink`           | Sign-in with a link by email                                                    |
| `emailOtp`            | Sign-in with a code by email                                                    |
| `phoneNumber`         | Sign-in with a code by text: Twilio, Vonage, MessageBird or your own sender     |
| `anonymous`           | Guest accounts that can become real ones                                        |
| `lastLoginMethod`     | Remembers how the user signed in last                                           |
| `genericOAuth`        | Any OAuth provider, with presets for Auth0, Okta, Keycloak, Entra ID and others |
| `multiSession`        | Several accounts signed in at once in one browser                               |
| `oneTimeToken`        | Hands a signed-in session on to another app or device                           |
| `deviceAuthorization` | Sign-in for TVs and terminals (RFC 8628)                                        |
| `organization`        | Organizations, teams, invitations, roles and permissions                        |
| `admin`               | User management, bans and impersonation                                         |
| `apiKey`              | API keys for users and organizations                                            |
| `sso`                 | OpenID Connect single sign-on for a customer's verified email domain            |
| `ssoSetup`            | A setup page your customer's IT team fills in                                   |
| `scim`                | SCIM 2.0 user provisioning                                                      |
| `webhooks`            | Signed event deliveries with retries                                            |
| `auditLog`            | A tamper-evident, exportable history of security events                         |
| `privacy`             | Consent, data export, erasure and retention                                     |
| `openApi`             | An OpenAPI document of your endpoints                                           |

By default the `admin` plugin asks for a second factor from the last 600 seconds before role
changes, password replacement, removal and impersonation. Give your administrators two-factor and
set `twoFactor({ stepUp: true })`, or they can't do these.

Passkeys are in
[`@authward/passkey`](https://github.com/MoElsherbiny/Authward/blob/main/packages/passkey/README.md),
and SAML is in
[`@authward/saml`](https://github.com/MoElsherbiny/Authward/blob/main/packages/saml/README.md).

## Documentation

- [Plugins](https://authward.buildwithsherbo.com/docs/plugins)
- [Access control](https://authward.buildwithsherbo.com/docs/concepts/access-control)
- [Plugin reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/plugins.md)
- [Passwordless sign-in](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/passwordless.md)
- [Organizations](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/organization.md)
- [Build a plugin](https://github.com/MoElsherbiny/Authward/blob/main/docs/guides/build-a-plugin.md)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
