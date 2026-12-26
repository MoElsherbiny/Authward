# Passwordless sign-in

`@authward/plugins` signs users in with a link, a code or nothing at all. Each plugin works
alone or next to email and password, and every sign-in it starts still runs the
[sign-in checks](plugins.md#sign-in-checks), so two-factor and risk checks apply.

| Plugin                                | The user signs in with                                 |
| ------------------------------------- | ------------------------------------------------------ |
| [`magicLink`](#magiclink)             | A link sent by email                                   |
| [`emailOtp`](#emailotp)               | A code sent by email                                   |
| [`phoneNumber`](#phonenumber)         | A code sent by text or WhatsApp                        |
| [`anonymous`](#anonymous)             | Nothing: a guest who can make an account later         |
| [`lastLoginMethod`](#lastloginmethod) | Any method. It remembers which one, for your next page |

Add the plugin to the server, and its client plugin to the client:

```ts
import { createAuth } from '@authward/core'
import { magicLink } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [magicLink({ sendMagicLink: ({ email, url }) => sendEmail(email, url) })],
})
```

```ts
import { createAuthClient } from '@authward/client'
import { magicLinkClient } from '@authward/plugins/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({ plugins: [magicLinkClient()] })
```

The others are `emailOtpClient`, `phoneNumberClient`, `anonymousClient` and `lastLoginMethodClient`.
Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely).

Codes and link tokens are stored as hashes, work once, and expire. Wrong codes count
against the code, so it is deleted after `allowedAttempts` tries.

Signing in by link or code also protects people whose address was used by someone else first.
When the account's email was still unverified, its password, linked providers, passkeys, API keys
and sessions are removed before the sign-in, and `user.credentials-removed` is emitted. The user
can set a new password with a reset.

## magicLink

```ts
magicLink({
  sendMagicLink: ({ email, url }) => sendEmail(email, `Sign in: ${url}`),
  expiresIn: 300, // seconds, default 5 minutes
  maxLinksPerHour: 10, // per address
  disableSignUp: false, // true: only existing users
})
```

```ts
await authClient.signIn.magicLink({ email, callbackURL: '/dashboard' })
// also newUserCallbackURL and errorCallbackURL
```

The link opens `GET /magic-link/verify`, which starts the session and redirects to
`callbackURL`. When the link is opened in a different browser from the one that asked for
it, the user sees a short "Sign in on this device?" page first. That stops email scanners
from using the link, and stops a link someone else asked for from signing you in.

- Redirect URLs must be on your origin or in `trustedOrigins`.
- A link that is wrong, used or expired goes to `errorCallbackURL`, or else `callbackURL`, with
  `?error=` and a lower-case code, such as `invalid_token`.
- Rate limit: 3 links a minute per IP, and `maxLinksPerHour` per address. Past the hourly limit the
  answer stays the same and nothing is sent.
- An error in `sendMagicLink` is logged, not returned.

Server name: `signInMagicLink`.

## emailOtp

```ts
emailOtp({
  sendVerificationOTP: ({ email, otp, type }) => sendEmail(email, `Your code: ${otp}`),
  otpLength: 6, // 6 to 8
  expiresIn: 300,
  allowedAttempts: 3,
  maxCodesPerHour: 10, // per address
  disableSignUp: false,
})
```

```ts
await authClient.emailOtp.sendVerificationOtp({ email, type: 'sign-in' })
// The user types the code from the email into your page.
await authClient.signIn.emailOtp({ email, otp: code })
```

| Client method                                      | What it does                                                                 |
| -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `emailOtp.sendVerificationOtp({ email, type })`    | Sends a code. `type` is `sign-in`, `email-verification` or `forget-password` |
| `signIn.emailOtp({ email, otp, name })`            | Signs in, creating the user if allowed                                       |
| `emailOtp.verifyEmail({ email, otp })`             | Marks the email as verified                                                  |
| `emailOtp.resetPassword({ email, otp, password })` | Sets a new password and ends sessions                                        |

Asking for a code never reveals whether an account exists: unknown addresses get the same answer,
the same limits and the same errors for wrong codes. Set `advanced.waitUntil` so the response never
waits for the email; without it, an address with no account waits about as long as a real send.
An error in `sendVerificationOTP` is logged, not returned.

Wrong codes count per address, across new codes, with the `lockout` settings of `emailAndPassword`
(ten in 15 minutes by default), then answer `TOO_MANY_REQUESTS`. Each one emits `sign-in.failed` with
`method` and `purpose`. A password reset checks the code first and the new password second. A
password that is refused doesn't use the code up.

Error codes: `INVALID_OTP` (400), `TOO_MANY_ATTEMPTS` (429) once the code is deleted, and
`TOO_MANY_REQUESTS` (429). Server names: `sendVerificationOTP`, `signInEmailOTP`, `verifyEmailOTP`
and `resetPasswordEmailOTP`.

## phoneNumber

```ts
import { phoneNumber, twilioSms } from '@authward/plugins'

phoneNumber({
  sms: twilioSms({ accountSid, authToken, from: '+15550100' }), // or vonageSms, messageBirdSms
  allowedCountries: ['US', 'CA', 'GB'], // set this in production
  maxCodesPerHour: 5, // per number
  maxCodesPerUserPerHour: 10, // per signed-in user, to any number
  maxCodesPerHourOverall: 5000, // the whole app; no limit unless set
  // Lets a new number make an account. Without it, only numbers already on an account can sign in.
  signUpOnVerification: {
    getTempEmail: (n) => `${n.slice(1)}@phone.example.com`,
  },
})
```

Numbers are stored in E.164 form (`+14155550123`). `normalizePhoneNumber` does the same for your own
code. Give `sms` for a ready-made sender, or `sendOTP` to send it your own way.
`twilioSms({ channel: 'whatsapp' })` sends through WhatsApp. While you develop,
`sms: consoleSms(console.log)` prints the text instead of sending it, and refuses to run in
production.

```ts
await authClient.phoneNumber.sendOtp({ phoneNumber: '+14155550123' })
await authClient.phoneNumber.verify({ phoneNumber: '+14155550123', code })
```

### Limits on texts

Texts cost money, and attackers earn from texts to numbers they rent. `allowedCountries` takes
two-letter country codes or number prefixes such as `+49`. `+1` means the US and Canada only: the
Caribbean and Pacific places that share `+1`, and 900 numbers, need their own entry, such as `JM` or
`+1876`. `+44` leaves out Jersey, Guernsey, the Isle of Man and 070 numbers. `RU` and `KZ` split `+7`,
while `+7` covers both. The limits and the country list also apply to
[two-factor texts](plugins.md#text-codes). An attacker can use up `maxCodesPerHourOverall` and stop
codes for everyone, so set it well above your busiest hour.

### Sign in, verify and reset

A number with no account gets the same answers as one with an account, including
`TOO_MANY_CODES` and `PHONE_NUMBER_NOT_ALLOWED`. Wrong codes lock a number the way they lock an
[email address](#emailotp).

| Client method                                                  | What it does                             |
| -------------------------------------------------------------- | ---------------------------------------- |
| `phoneNumber.sendOtp({ phoneNumber })`                         | Texts a code                             |
| `phoneNumber.verify({ phoneNumber, code })`                    | Verifies the number, signs in or adds it |
| `signIn.phoneNumber({ phoneNumber, password })`                | Signs in with a verified number          |
| `phoneNumber.requestPasswordReset({ phoneNumber })`            | Texts a reset code                       |
| `phoneNumber.resetPassword({ phoneNumber, otp, newPassword })` | Sets a new password                      |

A signed-in user who verifies a number adds it to their account. That needs a sign-in within
`session.freshAge`, or a recent second factor when two-factor is on.

| Option                | Default      | What it does                                                 |
| --------------------- | ------------ | ------------------------------------------------------------ |
| `otpLength`           | `6`          | Digits in a code, 6 to 8                                     |
| `expiresIn`           | `300`        | Seconds a code works                                         |
| `allowedAttempts`     | `3`          | Wrong tries before the code is deleted                       |
| `message`             | English text | `(code) => string`, the text that `sms` sends                |
| `validatePhoneNumber` | none         | Your own check, such as a carrier lookup. `false` refuses it |

Error codes: `INVALID_PHONE_NUMBER` (400), `PHONE_NUMBER_NOT_ALLOWED` (403), `PHONE_NUMBER_IN_USE`
(409), `TOO_MANY_CODES` (429) and `INVALID_PHONE_NUMBER_OR_PASSWORD` (401). Server names:
`sendPhoneNumberOTP`, `verifyPhoneNumber`, `signInPhoneNumber`, `requestPasswordResetPhoneNumber` and
`resetPasswordPhoneNumber`.

## anonymous

```ts
anonymous({
  onLinkAccount: ({ anonymousUser, newUser }) => moveCart(anonymousUser.id, newUser.id),
})
```

`authClient.signIn.anonymous()` starts a session for a guest. When the guest later signs up with an
email or signs in, `onLinkAccount` runs and the guest user is deleted (keep it with
`disableDeleteAnonymousUser`). The deletion runs your `user.deleteUser` hooks and emits
`user.deleted`, as for any account. When `onLinkAccount` throws, the error is logged, the sign-in goes
on and the guest is kept.

Guests can't change how their account signs in: email, password, two-factor, API keys and device
approval answer `ANONYMOUS_NOT_ALLOWED`. Add more with `blockedPaths: ['/organization/*']`. They can
delete their data.

A guest who verifies a phone number, links a provider or adds a passkey becomes a real user in
place. `isAnonymous` turns false, `user.upgraded` is emitted, `onLinkAccount` doesn't run, and the
account is never deleted as a guest. The placeholder email stays until they change it. Rate limit:
10 a minute per IP.

## lastLoginMethod

```ts
lastLoginMethod({ storeInDatabase: false, maxAgeDays: 30 })
```

After each sign-in a readable cookie holds the method, such as `email`, `github` or
`magic-link`. Show that button first on your sign-in page:

```ts
import { getLastLoginMethod } from '@authward/plugins/client'
getLastLoginMethod() // 'github' or null
```

The cookie holds no secret. With `storeInDatabase`, the user also gets a `lastLoginMethod`
field.

## Related pages

- [Passkeys](passkey.md), for sign-in with a face, a fingerprint or a security key.
- [Two-factor](plugins.md#twofactor), which can ask for more after a link or a code.
- [Email templates](email-templates.md), for the messages these plugins send.
