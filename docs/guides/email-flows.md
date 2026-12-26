# Email verification, password reset and confirmation flows

How to set up transactional auth emails end to end: verification, password resets, security
notices, custom frontend pages, background sending with `advanced.waitUntil`, and protection
against corporate mail scanners that prefetch links.

## 1. Connect templates and a sender

Install `@authward/email-templates` for localized HTML and plain-text templates (English and Arabic
RTL built in, extensible with `defineLocale`) and Web-standard senders for Resend, Postmark,
SendGrid, Amazon SES, Cloudflare Email and SMTP:

```bash
pnpm add @authward/email-templates
```

Wire the callbacks into `createAuth` and wrap your sender with `limitPerRecipient` so no single
inbox can be flooded:

```ts
import { createAuth } from '@authward/core'
import { authEmails, limitPerRecipient, resendSender } from '@authward/email-templates'

const send = limitPerRecipient(resendSender({ apiKey: process.env.RESEND_API_KEY! }))

const emails = authEmails({
  appName: 'Acme',
  from: 'Acme <no-reply@acme.com>',
  send,
  trustedOrigins: ['https://app.acme.com'],
  expiresIn: { verifyEmail: 60, passwordReset: 30 },
})

export const auth = createAuth({
  database,
  baseURL: 'https://app.acme.com',
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: emails.sendResetPassword,
    sendSecurityNotice: emails.sendSecurityNotice,
  },
  emailVerification: {
    sendVerificationEmail: emails.sendVerificationEmail,
    sendOnSignUp: true,
    autoSignInAfterVerification: false,
  },
  user: {
    changeEmail: {
      enabled: true,
      sendChangeEmailConfirmation: async ({ user, newEmail, url }) => {
        await send({
          to: user.email,
          from: 'Acme <no-reply@acme.com>',
          subject: 'Approve your email change',
          text: `Approve changing your Acme email to ${newEmail}: ${url}`,
          html: `<p>Approve changing your Acme email to ${newEmail}: <a href="${url}">Approve</a></p>`,
        })
      },
    },
    deleteUser: {
      enabled: true,
      sendDeleteAccountVerification: emails.sendDeleteAccountVerification,
    },
  },
  advanced: {
    // Send emails after the HTTP response so slow providers never leak timing.
    waitUntil: (promise) => {
      void promise
    },
  },
})
```

- Set `trustedOrigins` on `authEmails` so any link outside your domain is refused before sending.
- If you change `emailVerification.expiresIn` or `emailAndPassword.resetPasswordTokenExpiresIn`,
  pass the matching minutes in `authEmails({ expiresIn })` so the email copy matches the real
  expiry.
- On Cloudflare Workers use `waitUntil` from `cloudflare:workers`, on Vercel use `waitUntil` from
  `@vercel/functions`, and in Next.js App Router use `after` from `next/server`.

## 2. Email verification flow

When `emailAndPassword.requireEmailVerification` is `true` (the default whenever
`sendVerificationEmail` is set):

1. `authClient.signUp.email({ name, email, password, callbackURL: '/welcome' })` sends a
   single-use verification link and returns `{ user: null, signedIn: false }`, whether or not the
   address already has an account (preventing email enumeration).
2. If the user tries to sign in before verifying, `signIn.email` returns `403 EMAIL_NOT_VERIFIED`.
   Offer a button to resend the link:

```ts
const { error } = await authClient.signIn.email({ email, password })

if (error?.code === 'EMAIL_NOT_VERIFIED') {
  await authClient.sendVerificationEmail({ email, callbackURL: '/welcome' })
  showMessage('Check your inbox for a fresh verification link.')
}
```

3. When the user opens the emailed link (`/api/auth/verify-email?token=...&callbackURL=/welcome`),
   Authward verifies the address and redirects to `/welcome` — or to
   `/welcome?error=invalid_token` if the link expired or was already used.

Setting `emailVerification.autoSignInAfterVerification: true` signs the user in when they confirm
the link, still enforcing bans, lockouts and two-factor challenges.

## 3. Password reset flow

Password reset uses two screens: one to request the link and one to choose the new password.

### Request a reset link

```ts
// Always show the same confirmation message — never reveal if the email exists.
await authClient.requestPasswordReset({
  email,
  redirectTo: '/reset-password',
})
showMessage('If an account exists for that email, a reset link is on its way.')
```

The emailed link hits `GET /api/auth/reset-password/:token?callbackURL=/reset-password`. Authward
validates the token without consuming it yet (so a link preview or mail scanner cannot burn the
user's reset link) and redirects to `/reset-password?token=...`, or `/reset-password?error=invalid_token`.

### Submit the new password

```ts
const token = new URLSearchParams(location.search).get('token')

if (!token) {
  showMessage('This reset link is invalid or has expired.')
} else {
  const { error } = await authClient.resetPassword({ token, newPassword })
  if (error) showMessage(error.message)
  else location.assign('/sign-in')
}
```

By default, completing a reset revokes all existing sessions (`revokeSessionsOnPasswordReset: true`),
clears account lockout for that email, and cancels any other pending reset links. Authward keeps
the last three active reset links valid until one is consumed so an attacker requesting resets
cannot invalidate the legitimate owner's link.

## 4. Mail-scanner-safe confirmation flows

Corporate email gateways (such as Microsoft Defender Safe Links and Mimecast) prefetch every URL
in incoming messages with a `GET` request. If a `GET` link acted immediately, a mail scanner could
verify a stranger's sign-up, approve an email change, or delete an account before the user clicked.

Authward protects verification, email-change approval and account-deletion links with
`emailLinks.confirm`:

| Mode       | Behavior when a `GET` email link is opened                                                                                                                              |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'auto'`   | Default. Acts immediately only in the same browser that requested the link or is signed in as that user; otherwise renders a confirmation button that submits a `POST`. |
| `'always'` | Always shows the confirmation step before consuming the token.                                                                                                          |
| `'never'`  | Acts immediately on `GET`. Avoid unless you have another scanner safeguard.                                                                                             |

### Using a custom confirmation page

By default, Authward renders a minimal, zero-script confirmation HTML page. To match your app's
design, set `emailLinks.confirmURL`:

```ts
import { createAuth } from '@authward/core'

export const auth = createAuth({
  database,
  baseURL: 'https://app.acme.com',
  emailLinks: {
    confirm: 'auto',
    confirmURL: '/auth/confirm',
  },
})
```

Authward redirects non-matching browsers to `/auth/confirm?token=...&action=...&callbackURL=...`,
where `action` is one of `verify-email`, `change-email`, `confirm-email-change`, or `delete-user`.
Show a button that posts `{ token, callbackURL }` back to the matching `POST` endpoint:

```ts
const params = new URLSearchParams(location.search)
const token = params.get('token') ?? ''
const action = params.get('action')
const callbackURL = params.get('callbackURL') ?? '/dashboard'

async function confirmAction() {
  if (action === 'verify-email' || action === 'change-email') {
    const { error } = await authClient.$fetch({
      path: '/verify-email',
      method: 'POST',
      body: { token, callbackURL },
    })
    if (!error) location.assign(callbackURL)
    return
  }
  if (action === 'confirm-email-change') {
    const { error } = await authClient.$fetch({
      path: '/change-email/confirm',
      method: 'POST',
      body: { token, callbackURL },
    })
    if (!error) location.assign(callbackURL)
    return
  }
  if (action === 'delete-user') {
    const { error } = await authClient.$fetch({
      path: '/delete-user/callback',
      method: 'POST',
      body: { token, callbackURL },
    })
    if (!error) location.assign(callbackURL)
  }
}
```

## 5. Testing locally without an email provider

During local development, log links to the terminal instead of configuring SMTP or an API key, or
use `npx @authward/cli init --email console`:

```ts
import { createAuth } from '@authward/core'

const isDev = process.env.NODE_ENV !== 'production'

export const auth = createAuth({
  database,
  emailAndPassword: {
    enabled: true,
    sendResetPassword: async ({ user, url }) => {
      if (isDev) process.stdout.write(`Reset link for ${user.email}: ${url}\n`)
    },
  },
  emailVerification: {
    sendVerificationEmail: async ({ user, url }) => {
      if (isDev) process.stdout.write(`Verify link for ${user.email}: ${url}\n`)
    },
  },
})
```

Never log raw reset or verification links in production — `npx @authward/cli doctor --production`
warns when a production setup lacks a real email sender.

## Related pages

- [Email and password](../api/email-password.md): every option, lockout rule and endpoint
- [Email templates and senders](../api/email-templates.md): built-in templates, locales and senders
- [Prebuilt UI](../api/ui.md): ready-made `VerifyEmail`, `ForgotPassword` and `ResetPassword` screens
- [Deployment and reverse proxies](deployment-and-proxies.md): configuring `baseURL` and `advanced.waitUntil`
