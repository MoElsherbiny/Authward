# Plugins and rate limits

`@authward/plugins` holds the first-party plugins: more ways to sign in, a second factor, admin tools,
organizations and enterprise sign-in. Add the ones you need to `plugins`. This page covers rate limits
and the security plugins, and links to the page of every other plugin.

```ts
import { createAuth } from '@authward/core'
import { trustedDevices, twoFactor } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [twoFactor({ issuer: 'Acme' }), trustedDevices()],
})
```

```ts
import { createAuthClient } from '@authward/client'
import { trustedDevicesClient, twoFactorClient } from '@authward/plugins/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({
  plugins: [twoFactorClient(), trustedDevicesClient()],
})
```

Many plugins add tables or columns. After adding one, update your database:
`npx @authward/cli generate` writes the schema for Drizzle, Prisma or SQL, and
`npx @authward/cli migrate` applies it with Kysely. See [the CLI](cli.md#generate).

## Find a plugin

| Plugin                                                                   | What it adds                                | Page                                                                      |
| ------------------------------------------------------------------------ | ------------------------------------------- | ------------------------------------------------------------------------- |
| `twoFactor`, `trustedDevices`, `riskChecks`, `captcha`, `haveIBeenPwned` | Protection for accounts and sign-in         | This page                                                                 |
| `username`, `openApi`                                                    | Sign-in by username, an OpenAPI document    | This page                                                                 |
| `magicLink`, `emailOtp`, `phoneNumber`, `anonymous`, `lastLoginMethod`   | Sign-in without a password                  | [Passwordless sign-in](passwordless.md)                                   |
| `genericOAuth`                                                           | Any OAuth 2.0 or OpenID Connect provider    | [Social sign-in](social.md#generic-oauth)                                 |
| `admin`                                                                  | User management, bans and impersonation     | [Admin](admin.md)                                                         |
| `organization`                                                           | Organizations, teams, roles and invitations | [Organizations](organization.md)                                          |
| `sso`, `ssoSetup`, `scim`                                                | Enterprise sign-in and provisioning         | [SSO](sso.md), [Setup portal](sso-setup.md), [SCIM](scim.md)              |
| `apiKey`                                                                 | Keys for scripts and services               | [API keys](api-key.md)                                                    |
| `deviceAuthorization`                                                    | Sign-in for a CLI or a TV                   | [Device sign-in](device-authorization.md)                                 |
| `multiSession`                                                           | Several accounts in one browser             | [Multiple accounts](multi-session.md)                                     |
| `oneTimeToken`                                                           | Handing a session to another app            | [One-time tokens](one-time-token.md)                                      |
| `auditLog`, `webhooks`, `privacy`                                        | Records, notifications and data requests    | [Audit log](audit-log.md), [Webhooks](webhooks.md), [Privacy](privacy.md) |

These have packages of their own: [passkeys](passkey.md), [JWT and OpenID Connect](jwt.md) and
[SAML](saml.md). To write one, see [Build a plugin](../guides/build-a-plugin.md).

## Rate limits (core)

Rate limits are on by default for HTTP requests. `auth.api` calls from your server skip them,
unless you pass `rateLimit: true`, as every call a visitor's form can trigger should.

| Paths                                                                     | Default                                     |
| ------------------------------------------------------------------------- | ------------------------------------------- |
| Every route                                                               | 100 requests per 60 seconds per IP and path |
| `/sign-in/*`, `/sign-up/*`, `/two-factor/*`                               | 3 per 10 seconds                            |
| Password reset, change and confirmation, verification email, change email | 3 per 10 seconds                            |
| Deleting the account, ending one session or all others                    | 3 per 10 seconds                            |

Many plugins set limits of their own for their routes. Your `customRules` win over all of them.

```ts
createAuth({
  rateLimit: {
    window: 60,
    max: 100,
    storage: 'database', // or 'memory' or 'secondary-storage'
    customRules: { '/sign-in/email': { window: 60, max: 5 }, '/get-session': false },
  },
  advanced: { ipAddressHeaders: ['cf-connecting-ip'] },
})
```

A limited request gets `429 TOO_MANY_REQUESTS` with a `Retry-After` header.

**Where counters live.** The default is `secondary-storage` when your `secondaryStorage` can count,
`database` when it can't, and `memory` when you have none. Memory counters are per server, so use
another storage on serverless.

**Your own store.** Pass `store`, an object with `hit(key, rule, now)` that returns
`{ count, resetAt }`. It must count atomically. On Cloudflare Workers, use `durableObjectRateLimit`
from [`@authward/workers`](workers.md). Account lockout keeps its counts in `rateLimit.storage`, which
defaults to `database` when you pass a `store`.

**The client's IP.** Limits count per client IP: set `advanced.ipAddressHeaders` to the header your
host sets. IPv6 addresses are counted by their first 64 bits, because one client usually holds a whole
/64 and could otherwise rotate addresses to dodge the limit.

When the IP is unknown, a warning is logged once and everyone shares one count, with 20 times the
limit, on paths with a rule of their own, such as sign-in. Other paths are not counted then.
`rateLimit.withoutIp: 'skip'` turns that shared count off, for a server something else already
protects.

Password sign-ins also lock an email or phone number after repeated wrong passwords,
whatever IP they come from. See `emailAndPassword.lockout` in
[Email and password](email-password.md#account-lockout).

## Sign-in checks

Every sign-in method, with a password or without, runs the same checks before a session starts:

1. `inspect`: every plugin adds facts, such as "this is a trusted device".
2. `assess`: each plugin answers `allow`, `challenge` or `block`. The strictest answer wins.
3. A challenge returns `{ challenge, methods }` instead of a session. The user passes it with
   any offered method, then the session starts.
4. `onSuccess`: runs after the session starts. An error there is logged and the sign-in goes on.

The first method of the first plugin that offers one is the `challenge`, so plugin order decides
it. A code is sent right away only when it is that first method. With `passkey()` before
`twoFactor({ method: 'sms' })`, a user with a passkey is asked for it, and `twoFactor.sendSms()`
sends a text if they choose that instead.

Error codes: `SIGN_IN_BLOCKED` (403), `CHALLENGE_REQUIRED` (401), `CHALLENGE_LOCKED` (403,
after five wrong codes; sign in again).

## twoFactor

Asks for a second proof after the password: a code from an authenticator app, an email or a text, or a
backup code.

```ts
twoFactor({
  method: 'totp', // or 'email-otp' or 'sms': the method offered first
  issuer: 'Acme', // the name authenticator apps show
  totp: { digits: 6, period: 30 },
  otp: { length: 6, expiresIn: 300, sendCode: ({ email, code }) => sendEmail(email, code) },
  backupCodes: { amount: 10 },
})
```

| Client method                                 | What it does                                                    |
| --------------------------------------------- | --------------------------------------------------------------- |
| `twoFactor.enable({ password, method })`      | Starts setup. Returns `totpURI` for a QR code and backup codes. |
| `twoFactor.confirm({ code })`                 | Confirms the authenticator app with its first code.             |
| `twoFactor.disable({ password })`             | Turns two-factor off.                                           |
| `twoFactor.generateBackupCodes({ password })` | Replaces the backup codes.                                      |
| `twoFactor.getTotpUri({ password })`          | Shows the QR link again, until `confirm` accepts a code.        |
| `twoFactor.sendOtp()`                         | Emails a code during a challenge.                               |
| `twoFactor.sendSms()`                         | Texts a code during a challenge.                                |
| `twoFactor.verify({ code, trustDevice })`     | Passes the challenge and starts the session.                    |

To turn it on for a user with an authenticator app:

```ts
// 1. Show data.totpURI as a QR code, and data.backupCodes once.
const { data } = await authClient.twoFactor.enable({ password })
// 2. The user types the first code from the app. Two-factor is on after this.
await authClient.twoFactor.confirm({ code })
```

To ask for the code when they sign in:

```ts
const { data } = await authClient.signIn.email({ email, password })
if (data && 'challenge' in data) {
  // No session yet. Show a code field; data.methods lists what the user may use.
  await authClient.twoFactor.verify({ code, trustDevice: true })
}
```

### When the password is needed

`password` can be left out of `enable` and `getTotpUri` while the session is fresh
(`session.freshAge`, ten minutes by default) and two-factor is still off.

Once it is on, `enable`, `disable`, `generateBackupCodes` and `getTotpUri` need the password or a
[step-up](#step-up-before-sensitive-changes) in this session, and answer `STEP_UP_REQUIRED` (403)
without one. For users with no password, call `twoFactor.stepUp` or a passkey step-up first.

### Codes and secrets

Setting up a new authenticator doesn't touch the current one. The old app and the old backup codes
keep working until `confirm` accepts a code from the new app, within an hour.

TOTP secrets are encrypted with your secret; backup codes and email codes are stored as hashes. Each
TOTP code works once. Wrong codes count per user across sign-ins, with the `lockout` settings of
`emailAndPassword`, and emit `sign-in.challenge-failed`. After a magic link or an email code, an
emailed code is not accepted as the second factor.

Server names: `enableTwoFactor`,
`confirmTwoFactor`, `disableTwoFactor`, `generateBackupCodes`, `getTotpUri`,
`sendTwoFactorOtp`, `sendTwoFactorSms`, `verifyTwoFactor`, `sendStepUpCode` and
`stepUpTwoFactor`. Events: `two-factor.enabled`, `two-factor.disabled` and
`two-factor.backup-codes-replaced`.

### After a redirect

A sign-in that leaves the page, such as at a provider or from a magic link, can't answer with a
challenge. It goes back to `callbackURL` with `?challenge=totp&methods=totp,backup-code` instead,
and a cookie holds the pending sign-in. Show the second step there: the
[prebuilt UI](ui.md#the-second-step) does it for you.

### Text codes

```ts
twoFactor({
  method: 'sms', // offer text codes first
  sms: { sendCode: ({ phoneNumber, code }) => sendText(phoneNumber, code) },
})
```

A user with a verified phone number (from the [phoneNumber](passwordless.md#phonenumber)
plugin) can use `sms`. During a challenge, `twoFactor.sendSms()` texts the code and
`twoFactor.verify({ code })` checks it. Codes are hashed, work once and expire after
`otp.expiresIn`.

Texts count towards the hourly limits of the phoneNumber plugin and follow its `allowedCountries`.
Emailed codes are limited to ten an hour per user. Past a limit, `sendSms`, `sendOtp` and
`stepUp.sendCode` answer `TOO_MANY_CODES` (429). A sign-in still offers the other methods.

### Step-up before sensitive changes

```ts
twoFactor({ stepUp: true }) // or { extraPaths: ['/privacy/export', '/organization/*'], maxAge: 600 }
```

With `stepUp` on, a user with two-factor must prove it again before anything that changes how the
account signs in or hands out lasting access: changing the email or password, deleting the account,
linking a provider, creating or rotating API keys, adding or removing passkeys, verifying a phone
number, approving a device, and changing two-factor itself. Plugins mark such endpoints with
`stepUp: true` to join this list.

`extraPaths` adds routes to the list and `paths` replaces it. Both take exact paths or prefixes ending
in `/*`, and cover every method. A path that matches no endpoint is refused at start-up. Without a
fresh proof the request fails
with `STEP_UP_REQUIRED` (403). A proof lasts `maxAge` seconds (600 by default) for that
session.

```ts
await authClient.twoFactor.stepUp.sendCode({ method: 'email-otp' }) // or 'sms'
await authClient.twoFactor.stepUp({ code }) // an app code, an emailed or texted code, or a backup code
```

A passkey prompt also counts (see [Passkeys](passkey.md)). Five tries per 15 minutes per
user, then `TOO_MANY_REQUESTS`. Users without two-factor are not asked.

## trustedDevices

```ts
trustedDevices({ days: 30, maxPerUser: 10 })
```

After a passed challenge with `trustDevice: true`, the browser gets a signed httpOnly cookie
and the next sign-in from it skips two-factor. Only a hash of the cookie is stored. Every
device is forgotten after a new password, a new email, turning two-factor on, off or to a new
authenticator, and signing out of all or all other sessions. Each device also keeps a hash of the
settings it was trusted under, so an old one is refused even if its row was not deleted.

| Client method                   | Server name            | What it does                                        |
| ------------------------------- | ---------------------- | --------------------------------------------------- |
| `trustedDevices.list()`         | `listTrustedDevices`   | The user's devices, with `current` marking this one |
| `trustedDevices.revoke({ id })` | `revokeTrustedDevice`  | Forgets one device                                  |
| `trustedDevices.revokeAll()`    | `revokeTrustedDevices` | Forgets every device                                |

Events: `trusted-device.added`, `trusted-device.revoked`.

## riskChecks

Scores each sign-in from 0 to 100 and adds the score to the `sign-in.succeeded` event.

| Signal            | Weight           | When                                                         |
| ----------------- | ---------------- | ------------------------------------------------------------ |
| New device        | 40               | The user has signed in before, never from this browser (*)   |
| New country       | 20               | The user has known countries and this is not one             |
| Impossible travel | 40               | Over 100 km from the last sign-in, faster than `maxSpeedKmh` |
| Recent failures   | 5 each, up to 20 | Wrong passwords in the last `failureWindow` seconds          |
| IP reputation     | up to 20         | Your `ipReputation` check, 0 to 1                            |

(*) A browser is known by a random id in a signed cookie that lasts a year, not by its user agent.
Someone who clears cookies counts as a new device. Users an admin or a directory creates have no
history, so their first sign-in is not flagged. Wrong passwords and sign-ins are kept apart,
`historySize` of each.

```ts
import { cloudflareGeo, riskChecks } from '@authward/plugins'

riskChecks({
  thresholds: { challenge: 30, block: 80 }, // 0-29 allow, 30-79 code, 80+ block
  weights: { newDevice: 40 },
  impossibleTravel: { maxSpeedKmh: 900 }, // or false
  geo: cloudflareGeo(), // or headersGeo({ country: 'x-country', latitude: '...', longitude: '...' })
  ipReputation: async (ip) => 0,
  failureWindow: 900,
  historySize: 50,
  onBlock: ({ user, assessment }) => alertSecurityTeam(user, assessment),
})
```

**Location.** `cloudflareGeo()`, the default, reads the location Cloudflare Workers put on the
request. For another server behind Cloudflare's proxy, use `cloudflareGeo({ trustHeaders: true })`.
Elsewhere, use `headersGeo` with headers your own proxy overwrites, since a client can send any
header. With no location, the country and travel signals add nothing.

**Challenges.** A challenge uses two-factor. A user without two-factor gets an email code when
`twoFactor` has `otp.sendCode`; with no way to challenge, the sign-in is blocked, and a warning at
start-up says so. `scoreRisk` and `distanceKm` are exported for your own checks.

## auditLog

```ts
auditLog({ retentionDays: 90, retention: { 'admin.*': 365 } })
```

A tamper-evident record of security events, with retention rules, search, export to JSON,
CSV or JSON lines, and forwarding to a SIEM. See [Audit log](audit-log.md).

## privacy

```ts
privacy({ consents: { terms: { version: '2026-12', required: true } } })
```

Consent records with versions, a full data export, erasure or anonymization, and retention
jobs. See [Privacy](privacy.md).

## Generic OAuth

`genericOAuth({ config: [...] })` adds any OAuth 2.0 or OpenID Connect provider by
`discoveryUrl` or by hand-written URLs. It uses the same state, PKCE, ID token and linking
rules as the built-in providers. See [OAuth and social sign-in](social.md#generic-oauth).

## username

```ts
import { username } from '@authward/plugins/username'

createAuth({
  emailAndPassword: { enabled: true },
  plugins: [username({ minLength: 4, reserved: ['acme'] })],
})
```

Sign-up and sign-in with a username and password, next to email. It adds `username`, the unique
form used to sign in, and `displayUsername`, as the user typed it, to the user table.

| Name                  | Route                      | Body                                                         |
| --------------------- | -------------------------- | ------------------------------------------------------------ |
| `signUpUsername`      | `POST /sign-up/username`   | `{ username, password, email, name?, image?, callbackURL? }` |
| `signInUsername`      | `POST /sign-in/username`   | `{ username, password, callbackURL? }`                       |
| `isUsernameAvailable` | `POST /username/available` | `{ username }`, answers `{ available, reason? }`             |
| `changeUsername`      | `POST /username/change`    | `{ username, password? }`; needs a fresh session or password |

- **Normalization:** names are compared in Unicode NFKC and lower case, so `Ada` and `ada` are one.
- **Validation:** 3 to 30 characters, letters `a` to `z`, digits, and single `.`, `_` or `-` between
  them. Change it with `minLength`, `maxLength`, `pattern`, `normalize` and `validate`. `@` and
  spaces are always refused. A pattern for other alphabets also lets look-alike names in.
- **Reserved names:** about 80, such as `admin` and `support`, however they are punctuated. Add yours
  with `reserved`, or drop the list with `builtInReserved: false`.
- **Old names** stay unavailable to others for 30 days after a change (`releaseAfterDays`).
- **What it reveals:** sign-in answers an unknown name and a wrong password the same, with the same
  lockout as email. Whether a name is taken is public through sign-up and `isUsernameAvailable`;
  `availability: false` removes that route. When verification is required and a sign-up quietly
  fails because the email is taken, the name is held for 30 days, so it can't be used to find out.
- **No sign-up:** `disableSignUp: true` keeps sign-in and refuses new users.
- **No email:** `emailOptional: true` lets people sign up without one. They can't reset a forgotten
  password by email. It can't be combined with `requireEmailVerification`.

Error codes: `INVALID_USERNAME` (400), `USERNAME_TAKEN` (409), `INVALID_USERNAME_OR_PASSWORD` (401).
In the browser, add `usernameClient()` from `@authward/plugins/client`.

## captcha

```ts
captcha({ provider: 'cloudflare-turnstile', secretKey: process.env.TURNSTILE_SECRET! })
// or 'hcaptcha', or 'google-recaptcha' with minScore: 0.5
```

The browser sends the token in the `x-captcha-response` header (`CAPTCHA_HEADER`). Sign-up,
password reset, guest sign-in and every code or link request always need one. Sign-in needs one only
once an IP has entered `failedSignInsBeforeCaptcha` wrong passwords, codes or second-step codes (3 by
default) in 15 minutes, so most users never see it. IPv6 addresses count together by their first 64
bits. Change the lists with `endpoints` and `signInEndpoints`. Error codes:
`CAPTCHA_REQUIRED` (400), `CAPTCHA_FAILED` (403).

```ts
// captchaToken comes from the captcha widget on your page.
await authClient.signUp.email(
  { name, email, password },
  { headers: { 'x-captcha-response': captchaToken } },
)
```

## haveIBeenPwned

```ts
haveIBeenPwned({ failClosed: false })
```

Refuses new passwords found in known data breaches, with `PASSWORD_LEAKED` (400). Only the
first five characters of the password's SHA-1 hash leave your server.

It checks sign-up by email or username, password change, every reset route, plugin routes included,
and passwords set by admins. Add a route of your own with `paths`, such as
`paths: { '/my/set-password': 'password' }`.

When the service can't be reached the password is allowed and a warning is logged, unless
`failClosed` is set. The check gives up after `timeoutMs` (3000 by default).

## OpenAPI document

`openApi()` serves an OpenAPI 3.1 document of the routes you turned on at `GET /openapi.json`, for
clients in other languages. It is off unless you add it.

```ts
import { openApi } from '@authward/plugins/open-api'

createAuth({ plugins: [openApi({ allow: (ctx) => isTeamMember(ctx) })] })
```

Inputs are described in full and answers only as JSON. Server-only calls are left out. `allow`
decides who may read it: without it anyone can, and a refused caller gets a 404.

## Related pages

- [Audit log](audit-log.md), [Privacy](privacy.md) and [Passkeys](passkey.md): dedicated plugin guides
- [Organizations](organization.md), [Admin](admin.md) and [API keys](api-key.md): multi-tenant and operator plugins
- [Build a plugin](../guides/build-a-plugin.md): writing custom `AuthPlugin` modules
- [Shared storage with Redis](../guides/shared-storage.md): distributed rate limits and lockouts
