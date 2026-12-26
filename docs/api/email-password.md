# Email and password

Sign up, sign in, verify emails, reset and change passwords, change the email and delete
the account. Everything is off until you turn it on. This setup turns on all of it:

```ts
import { createAuth } from '@authward/core'

export const auth = createAuth({
  secret: process.env.AUTH_SECRET,
  database: adapter,
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => {
      await mailer.send(user.email, 'Reset your password', `Open this link: ${url}`)
    },
  },
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      await mailer.send(user.email, 'Verify your email', `Open this link: ${url}`)
    },
  },
  user: { changeEmail: { enabled: true }, deleteUser: { enabled: true } },
})
```

`adapter` is your [database adapter](adapters.md) and `mailer` your email service. For ready-made emails
and senders, see [Email templates and senders](email-templates.md).

In the browser, call the routes with the [typed client](client.md):

```ts
const signUp = await authClient.signUp.email({
  name: 'Mo',
  email,
  password,
  callbackURL: '/welcome',
})
if (signUp.error) showMessage(signUp.error.message)
else if (!signUp.data.signedIn) showMessage('Open the link we sent you, then sign in.')

const signIn = await authClient.signIn.email({ email, password })
if (signIn.error?.code === 'EMAIL_NOT_VERIFIED') await authClient.sendVerificationEmail({ email })
```

The [prebuilt screens](ui.md) do this for you.

## Endpoints

| Name                     | Method and path                 | Result                                           |
| ------------------------ | ------------------------------- | ------------------------------------------------ |
| `signUpEmail`            | `POST /sign-up/email`           | `{ user, signedIn }`                             |
| `signInEmail`            | `POST /sign-in/email`           | `{ session, user }`, or a challenge              |
| `sendVerificationEmail`  | `POST /send-verification-email` | `{ status: true }`                               |
| `verifyEmail`            | `GET /verify-email`             | `{ status: true }`, a redirect or a confirm page |
| `verifyEmailPost`        | `POST /verify-email`            | `{ status: true }` or a redirect                 |
| `requestPasswordReset`   | `POST /request-password-reset`  | `{ status: true }`                               |
| `resetPasswordCallback`  | `GET /reset-password/:token`    | a redirect to your form                          |
| `resetPassword`          | `POST /reset-password`          | `{ status: true }`                               |
| `changePassword`         | `POST /change-password`         | `{ status: true }`                               |
| `setPassword`            | `POST /set-password`            | `{ status: true }`                               |
| `confirmPassword`        | `POST /confirm-password`        | `{ status: true }`                               |
| `changeEmail`            | `POST /change-email`            | `{ status: true }`                               |
| `confirmEmailChange`     | `GET /change-email/confirm`     | `{ status: true }`, a redirect or a confirm page |
| `confirmEmailChangePost` | `POST /change-email/confirm`    | `{ status: true }` or a redirect                 |
| `deleteUser`             | `POST /delete-user`             | `{ status: true, outcome }`                      |
| `deleteUserCallback`     | `GET /delete-user/callback`     | `{ status: true }`, a redirect or a confirm page |
| `deleteUserCallbackPost` | `POST /delete-user/callback`    | `{ status: true }` or a redirect                 |
| `deletionStatus`         | `GET /delete-user/status`       | `{ deleteAt }`                                   |
| `cancelUserDeletion`     | `POST /delete-user/cancel`      | `{ cancelled }`                                  |
| `purgeExpired`           | server only                     | counts of what it removed; see below             |
| `updateUser`             | `POST /update-user`             | `{ user }`                                       |
| `uiConfig`               | `GET /ui-config`                | what sign-in screens may show; see below         |

- When verification is required, sign-up answers `{ user: null, signedIn: false }`, whether or not the
  address was taken.
- With a plugin such as two-factor, sign-in may answer `{ challenge, methods }` instead of a session.
  See [Sign-in checks](plugins.md#sign-in-checks).

Inputs:

- `signUpEmail`: `{ name, email, password, image?, callbackURL? }`
- `signInEmail`: `{ email, password, callbackURL? }`
- `sendVerificationEmail`: `{ email, callbackURL? }`
- `requestPasswordReset`: `{ email, redirectTo? }`
- `resetPassword`: `{ token, newPassword }`
- `changePassword`: `{ currentPassword, newPassword, revokeOtherSessions? }`
- `setPassword`: `{ newPassword }`, for a signed-in user without a password, such as after a social
  sign-in. It needs a fresh session, or a recent second factor from users who have one, and answers
  `PASSWORD_ALREADY_SET` when there is one.
- `confirmPassword`: `{ password }`
- `changeEmail`: `{ newEmail, password?, callbackURL? }`
- `deleteUser`: `{ password?, callbackURL? }`
- `updateUser`: `{ name?, image?, ...extraFields }`. `image` must be an `http` or `https` link,
  or `null` to remove it. `null` also clears an optional extra field. The email, `emailVerified` and
  fields marked `input: false`, such as `role`, never change here.

Emails are trimmed and stored in lower case.

With `emailVerification.autoSignInAfterVerification`, the link signs the user in through the
sign-in gate, so two-factor, bans and lockouts still apply: a user with two-factor gets the
challenge instead of a session.

## Options

| Option                                           | Default          | What it does                                                                   |
| ------------------------------------------------ | ---------------- | ------------------------------------------------------------------------------ |
| `emailAndPassword.enabled`                       | `false`          | Turns the endpoints on                                                         |
| `emailAndPassword.disableSignUp`                 | `false`          | Sign-in only, for apps that invite users                                       |
| `emailAndPassword.requireEmailVerification`      | on with a sender | No session until the email is verified. On when `sendVerificationEmail` is set |
| `emailAndPassword.minPasswordLength`             | `15`             | Unicode code points. Explicit minimum 8                                        |
| `emailAndPassword.maxPasswordLength`             | `128`            | At most 256                                                                    |
| `emailAndPassword.autoSignIn`                    | `true`           | Sign in after sign-up                                                          |
| `emailAndPassword.password`                      | scrypt           | Your own `PasswordHasher`                                                      |
| `emailAndPassword.sendResetPassword`             | none             | Sends the reset link; reset is off without it                                  |
| `emailAndPassword.resetPasswordTokenExpiresIn`   | `1800` (30 min)  | Seconds, 60 to 7 days                                                          |
| `emailAndPassword.revokeSessionsOnPasswordReset` | `true`           | Sign out every device after a reset                                            |
| `emailAndPassword.passwordHistory`               | `0`              | Refuse the last N passwords, up to 24                                          |
| `emailAndPassword.checkLeakedPasswords`          | `false`          | Check Have I Been Pwned (`true` or `{ fetch, timeoutMs }`)                     |
| `emailAndPassword.minPasswordScore`              | `0`              | Refuse passwords that score lower (0 to 4)                                     |
| `emailAndPassword.blockCommonPasswords`          | `true`           | Refuse common and guessable passwords; see below                               |
| `emailAndPassword.contextWords`                  | `[]`             | More words of 4 letters or more that a password may not contain                |
| `emailAndPassword.sendSecurityNotice`            | none             | Tells users about password and email changes, and linked or unlinked providers |
| `emailAndPassword.lockout`                       | on               | `{ maxFailures, window, duration }` or `false`; see below                      |
| `emailVerification.sendVerificationEmail`        | none             | Sends the verification link                                                    |
| `emailVerification.sendOnSignUp`                 | when required    | Send a link after sign-up                                                      |
| `emailVerification.sendOnSignIn`                 | `false`          | Send a new link when an unverified user signs in                               |
| `emailVerification.autoSignInAfterVerification`  | `false`          | Sign in when the link is opened                                                |
| `emailVerification.expiresIn`                    | `3600` (1 hour)  | Seconds, 60 to 7 days                                                          |
| `user.changeEmail.enabled`                       | `false`          | Turns `changeEmail` on                                                         |
| `user.changeEmail.sendChangeEmailConfirmation`   | none             | The current address must approve a change first                                |
| `user.deleteUser.enabled`                        | `false`          | Turns `deleteUser` on                                                          |
| `user.deleteUser.sendDeleteAccountVerification`  | none             | Delete only after a link in an email is opened                                 |
| `user.deleteUser.beforeDelete` / `afterDelete`   | none             | Run your code around a deletion; throw in `beforeDelete` to stop it            |
| `user.deleteUser.gracePeriod`                    | none             | Seconds to keep a deleted account, 1 hour to 90 days                           |
| `emailLinks.confirm`                             | `auto`           | When emailed links ask before they act: `auto`, `always` or `never`; see below |
| `emailLinks.confirmURL`                          | a built-in page  | Your own confirm page                                                          |
| `session.freshAge`                               | `600` (10 min)   | How new a session must be for risky changes                                    |

- The minimum length applies to new passwords, at sign-up, reset and change. Existing shorter passwords
  still work at sign-in.
- `blockCommonPasswords` refuses the 3,000 most common passwords, also with digits or symbols added at
  either end, and passwords that contain the user's name, the name part of their email or `appName`.
- Turning on `requireEmailVerification` without `sendVerificationEmail` fails at start-up.
- A refused password answers `PASSWORD_TOO_WEAK`, `PASSWORD_REUSED` or `PASSWORD_LEAKED`, and a wrong
  length `VALIDATION_ERROR`. When Have I Been Pwned can't be reached, the password is let through and a
  warning is logged.

## What sign-in screens may show

`GET /ui-config` lets a page show only what the server has on, before anyone signs in:

```json
{
  "emailPassword": { "enabled": true, "signUp": true, "minPasswordLength": 15 },
  "providers": [{ "id": "github", "label": "GitHub" }],
  "changeEmail": false,
  "deleteAccount": true,
  "plugins": { "magic-link": {}, "trusted-devices": { "days": 30 } },
  "hasPassword": null
}
```

It holds no secrets: provider ids and names, plugin ids, and the few settings a plugin marks as
`publicInfo`. `hasPassword` is about the signed-in user, and `null` when nobody is. The
[prebuilt screens](ui.md#what-the-server-has-on) read it with `fetchFeatures`.

## Password hashing

The default is scrypt with `N=2^14, r=8, p=5`, the OWASP minimum, which uses 16 MiB of
memory and so fits Cloudflare Workers. Authward uses the runtime's native scrypt where it
exists (Node.js 22.3 and later, Bun, Deno, and Workers with `nodejs_compat`), which is fast and
keeps the event loop free. Elsewhere it falls back to a TypeScript version over Web Crypto that
gives the same bytes but is several times slower, so turn on `nodejs_compat` on Workers.

Hashes are PHC strings such as `$scrypt$ln=14,r=8,p=5$…$…`. When you change the settings,
weaker hashes are upgraded at each user's next sign-in.

```ts
import { createAuth, createScryptHasher } from '@authward/core'

createAuth({
  emailAndPassword: {
    enabled: true,
    password: createScryptHasher({ logN: 15 }), // at most 17: a hash may use 256 MiB
  },
})
```

Or bring your own hasher, such as Argon2id on Node.js with `@node-rs/argon2`:

```ts
import { createAuth, type PasswordHasher } from '@authward/core'
import { hash, verify } from '@node-rs/argon2'

const argon: PasswordHasher = {
  hash: (password) => hash(password),
  verify: ({ hash: stored, password }) => verify(stored, password),
}

createAuth({ emailAndPassword: { enabled: true, password: argon } })
```

Your own hasher has to be able to check the hashes already in your database. Authward doesn't try the
default one after it.

Each hash takes about 250 ms of CPU. The Cloudflare Workers free plan allows 10 ms of CPU
per request, so use a paid plan there.

## Links in emails

Every link holds a 256-bit token that works once. Only its SHA-256 hash is stored. Asking
again makes the earlier link stop working, except for resets: the last three reset links work until
one is used, so a stranger who keeps asking can't cancel the owner's. One address gets at most five
reset and five verification emails in 15 minutes. A password reset, password change or email change cancels
every other link and unfinished sign-in of the account.

- Verification: `/api/auth/verify-email?token=…&callbackURL=…`. With a `callbackURL`, the
  user is sent there, or to `callbackURL?error=INVALID_TOKEN` when the link is bad.
- Reset: `/api/auth/reset-password/<token>?callbackURL=…` checks the token and sends the
  user to `callbackURL?token=…`. Your form posts `{ token, newPassword }` to
  `/reset-password`.
- Deletion: `/api/auth/delete-user/callback?token=…&callbackURL=…`.
- Email change approval: `/api/auth/change-email/confirm?token=…&callbackURL=…`.

### Links ask before they act

Company mail filters open every link. So a link that verifies an address, approves an email change
or deletes an account acts at once only in the browser that asked for it, or one signed in as the
same user. Anywhere else it shows a small page with a button, and nothing happens until the button
is pressed. To use a page of your own, set `emailLinks.confirmURL`:

```ts
createAuth({ emailLinks: { confirmURL: '/confirm' } })
```

It is opened with `token`, `action` (`verify-email`, `change-email`, `confirm-email-change` or
`delete-user`) and maybe `callbackURL`. After the user agrees, post `{ token, callbackURL }` to
`/verify-email` for the first two, `/change-email/confirm` or `/delete-user/callback`.
`emailLinks.confirm: 'always'` asks every time. `'never'` acts whenever a link is opened, so a
scanner can verify a stranger's sign-up.

A `callbackURL` must be a path such as `/dashboard`, or a full URL on `baseURL` or a
trusted origin. Anything else gives `INVALID_CALLBACK_URL`.

Email templates you can start from:

```text
Subject: Verify your email for {appName}
Hi {name}, open this link to verify your email: {url}
The link works once and expires in 1 hour. If you did not sign up, ignore this email.

Subject: Reset your {appName} password
Hi {name}, open this link to choose a new password: {url}
The link works once and expires in 30 minutes. If you did not ask, ignore this email.
```

## What attackers cannot learn

- Sign-in gives `INVALID_EMAIL_OR_PASSWORD` for a wrong password and an unknown email, after
  the same hashing work. A lock works the same for both.
- With `requireEmailVerification` (on by default once `sendVerificationEmail` is set), sign-up answers
  the same for a taken email. Turned off, it answers `USER_ALREADY_EXISTS`, so anyone can check whether
  an address has an account.
- Reset, resend and change email answer `{ status: true }` either way.
- A failing email callback is logged and never changes the answer.
- A slow mail service would give accounts away by timing. Set `advanced.waitUntil`, so emails are
  sent after the response: `waitUntil` from `cloudflare:workers`, `after` from `next/server`, or
  `(promise) => void promise` on a long-running server. Without it, answers for unknown addresses
  wait as long as recent sends took, which hides the difference well but not perfectly: the first
  send after a start has nothing to copy.

## Account lockout

After 10 wrong passwords in 15 minutes from one network, that network can't sign in to the email
for 15 minutes. After five times as many from different networks, nobody can. Sign-in then answers
`429 TOO_MANY_REQUESTS`, even with the right password. A successful sign-in clears the count, and
so does a password reset, so a locked-out user can always get back in by email.

```ts
createAuth({
  emailAndPassword: {
    enabled: true,
    lockout: { maxFailures: 10, window: 900, duration: 900 }, // the defaults; false turns it off
  },
})
```

- A network is an IPv4 address, or the first 64 bits of an IPv6 one. Without a client address, see
  `advanced.ipAddressHeaders`, there is only one count and the email locks for everyone after
  `maxFailures`.
- An email with no account is locked the same way, so a lock reveals nothing.
- Counts are stored under a keyed hash of the email, never the email itself.
- Counts live in `rateLimit.storage`: memory, the `rateLimit` table or secondary storage. With a
  `rateLimit.store` of your own, they go to the `rateLimit` table, so add it with `npx @authward/cli migrate`.
  Memory counts are per server, so use one of the others on serverless.
- `maxFailures` is 3 to 100, and `window` and `duration` are 60 seconds to 7 days.

One client can only lock itself out. Someone who controls five or more networks can still keep an
email locked. A device where the user signed in before is not affected: a signed cookie,
`known_device`, gives it a count of its own, with the same limit. On a new device the user can reset the
password, which ends the lock and makes that device known.

## Risky changes

`changeEmail`, `deleteUser`, `linkSocial`, `unlinkAccount` and ending other sessions need the
current `password`, or a fresh session: one that started, or was confirmed, within
`session.freshAge` (10 minutes). Otherwise they answer `SESSION_NOT_FRESH`. Ask for the password,
send it to `confirmPassword`, and try again; the session then counts as fresh. A recent second
factor counts too.

Wrong passwords on these routes are counted per user and emit `password.check-failed`. The last one
that `lockout.maxFailures` allows, the tenth by default, ends the session, so a stolen session can't be
used to guess the password. With `lockout: false` they are not counted.

`changePassword` checks the current password, gives this device a new
session token, and with `revokeOtherSessions: true` signs out the rest. `resetPassword`
signs out every device unless `revokeSessionsOnPasswordReset` is false.

With `sendVerificationEmail` set, a new email is only used once its link is opened, and the
old address gets a notice. Without it, the email changes at once and is marked unverified.

With `user.changeEmail.sendChangeEmailConfirmation` set and a verified current email, the
current address must approve the change first, so someone holding only a session cannot move
the account to their own inbox. The link works once, and stops working if the current address
changes meanwhile. Then the new address is verified as above.

`deleteUser` says what happened in `outcome`: `deleted`, `scheduled` with a grace period, or
`email-sent` when the user must open a link first. Show that, and not "deleted", every time.

## Deleting with a grace period

With `user.deleteUser.gracePeriod` set, `deleteUser` signs the user out everywhere and keeps
the account until the period ends. Asking again keeps the first date. During the period the
user can sign in, read `deletionStatus` and call `cancelUserDeletion`. Each step is a security event:
`user.deletion-scheduled`, `user.deletion-cancelled` and `user.deleted`.

Nothing is removed until you run the clean-up. Call it from a scheduled job, such as a Cloudflare Cron
Trigger, once a day:

```ts
let result = await auth.api.purgeExpired()
while (result.more) result = await auth.api.purgeExpired()
```

It removes accounts past their date, and deletes expired tokens, sessions and rate-limit counters, so
run it even without a grace period. It answers:

| Field           | What it is                                                                    |
| --------------- | ----------------------------------------------------------------------------- |
| `deletedUsers`  | Accounts removed                                                              |
| `deletedTokens` | Expired single-use tokens removed                                             |
| `deletedRows`   | Expired rows removed from other tables                                        |
| `failedUsers`   | Accounts it could not remove. They are logged and tried again on the next run |
| `more`          | True when it stopped early, after 5,000 tokens                                |

## Related pages

- [Sessions, cookies and CSRF](sessions.md)
- [OAuth and social sign-in](social.md)
- [Passwordless sign-in](passwordless.md) and [passkeys](passkey.md)
