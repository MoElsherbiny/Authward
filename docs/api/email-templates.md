# Email templates and senders

`@authward/email-templates` renders every auth email in the reader's language and sends it
with the provider you already use. It ships English and Arabic (right to left), and you can add
a language one email at a time.

```sh
pnpm add @authward/email-templates
```

```ts
import { createAuth } from '@authward/core'
import { authEmails, limitPerRecipient, resendSender } from '@authward/email-templates'
import { emailOtp, magicLink, organization } from '@authward/plugins'

const emails = authEmails({
  appName: 'Acme',
  from: 'Acme <no-reply@acme.com>',
  send: limitPerRecipient(resendSender({ apiKey: process.env.RESEND_API_KEY! })),
  trustedOrigins: ['https://acme.com'],
})

export const auth = createAuth({
  // ...
  emailAndPassword: {
    enabled: true,
    sendResetPassword: emails.sendResetPassword,
    sendSecurityNotice: emails.sendSecurityNotice,
  },
  emailVerification: { sendVerificationEmail: emails.sendVerificationEmail },
  plugins: [
    magicLink({ sendMagicLink: emails.sendMagicLink }),
    emailOtp({ sendVerificationOTP: emails.sendVerificationOTP }),
    organization({ sendInvitationEmail: emails.sendInvitationEmail }),
  ],
})
```

Pass only the callbacks of the features you use. `from` must be on a domain your provider has
verified. To check your setup, ask for a password reset for your own address.

The templates are plain functions that return a subject, an HTML body and a text body. They
need no React and run on Node.js, Bun, Deno, Workers and the edge. If you already design emails
with React Email, render your own components and pass the result to any sender below.

## The emails

| Kind                   | Values it needs                                  | Callback                        |
| ---------------------- | ------------------------------------------------ | ------------------------------- |
| `verifyEmail`          | `url`, optional `name`, `minutes`                | `sendVerificationEmail`         |
| `magicLink`            | `url`, optional `minutes`                        | `sendMagicLink`                 |
| `otp`                  | `code`, optional `minutes`                       | `sendVerificationOTP`           |
| `passwordReset`        | `url`, optional `name`, `minutes`                | `sendResetPassword`             |
| `invitation`           | `url`, `inviterName`, `organizationName`, `role` | `sendInvitationEmail`           |
| `newDevice`            | `device`, `location`, `time`, optional `url`     | `sendNewDeviceAlert`            |
| `passwordChanged`      | optional `name`                                  | `sendSecurityNotice`            |
| `emailChangeRequested` | `newEmail`                                       | `sendSecurityNotice`            |
| `emailChanged`         | `newEmail`                                       | `sendSecurityNotice`            |
| `accountLinked`        | `provider`                                       | `sendSecurityNotice`            |
| `accountUnlinked`      | `provider`                                       | `sendSecurityNotice`            |
| `deleteAccount`        | `url`, optional `minutes`                        | `sendDeleteAccountVerification` |
| `accountDeleted`       | optional `name`                                  | `sendAccountDeleted`            |

`sendDeleteAccountVerification` goes in `user.deleteUser`. Two callbacks are not Authward options, so
call them yourself: `sendAccountDeleted(user)` from `user.deleteUser.afterDelete`, and
`sendNewDeviceAlert` from your own code when you notice a new device.

To render one yourself:

```ts
import { renderEmail } from '@authward/email-templates'

const { subject, html, text } = renderEmail(
  'otp',
  { code: '482913', minutes: 5 },
  { appName: 'Acme', locale: 'ar', brand: { color: '#0f62fe' } },
)
```

The expiry line shows only when you pass `minutes` (or `days` for invitations). `authEmails`
uses the Authward defaults: 60 minutes to verify an email, 30 for a password reset, 5 for a
magic link or a code. If you change those settings, pass the same numbers in `expiresIn`, so the
email states the real expiry.

## Options

| Option           | Default                         | What it does                                             |
| ---------------- | ------------------------------- | -------------------------------------------------------- |
| `appName`        | required                        | Your product name, in subjects and the footer            |
| `from`           | required                        | The sender, as `address` or `Name <address>`             |
| `send`           | required                        | Sends each email: one of the [senders](#senders)         |
| `replyTo`        | none                            | Where replies go, when it is not the sender              |
| `locale`         | `Accept-Language`, then English | A language code, or a function that picks one per email  |
| `locales`        | none                            | Extra or replacement languages, made with `defineLocale` |
| `brand`          | near-black, no logo             | `{ color, logoUrl }`: a hex color and an `https` picture |
| `trustedOrigins` | any `https` address             | When set, links to anywhere else are refused             |
| `expiresIn`      | the Authward defaults above     | Minutes each link or code works, as the emails state it  |

## Languages

`authEmails` picks the language from the request's `Accept-Language` header, then falls back to
English. Pass `locale: 'ar'` to fix it, or a function to choose per reader:

```ts
authEmails({ ...options, locale: ({ email }) => usersById.get(email)?.language })
```

Arabic emails set `lang="ar"` and `dir="rtl"`, align text to the right and keep codes and links
left to right so they read correctly.

To add a language, define only the strings you have. Everything else falls back to English, or to
the `base` you pass:

```ts
import { defineLocale, en } from '@authward/email-templates'

const fr = defineLocale({
  code: 'fr',
  dir: 'ltr',
  messages: {
    common: { greeting: 'Bonjour {name},', greetingNoName: 'Bonjour,' },
    emails: { otp: { ...en.messages.emails.otp, subject: '{code} est votre code {appName}' } },
  },
})

authEmails({ ...options, locales: [fr] })
```

## Senders

Every sender has the same shape, `(message) => Promise<void>`, so you can swap providers or
write your own.

| Sender                    | Provider                          | Runs on                |
| ------------------------- | --------------------------------- | ---------------------- |
| `resendSender`            | Resend                            | Any runtime with fetch |
| `postmarkSender`          | Postmark (transactional stream)   | Any runtime with fetch |
| `sendgridSender`          | SendGrid v3                       | Any runtime with fetch |
| `sesSender`               | Amazon SES v2, signed with SigV4  | Any runtime with fetch |
| `cloudflareEmailSender`   | Cloudflare Email Service REST API | Any runtime with fetch |
| `cloudflareBindingSender` | Cloudflare `send_email` binding   | Cloudflare Workers     |
| `nodemailerSender`        | Any SMTP server, via Nodemailer   | Node.js                |

```ts
// Cloudflare Workers: no API key needed.
const send = cloudflareBindingSender(env.EMAIL)
```

```ts
// Amazon SES without the AWS SDK.
const send = sesSender({
  region: 'eu-central-1',
  credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID, secretAccessKey: env.AWS_SECRET_ACCESS_KEY },
})
```

HTTP senders take `timeout` in milliseconds (default 10 000) and `fetch`. For SMS and WhatsApp, the
Twilio, Vonage and MessageBird senders live in `@authward/plugins` with the phone number plugin.

## Security

- **No markup or header injection.** Every value is stripped of control characters, line breaks
  and bidirectional overrides, cut to 120 characters, then HTML-escaped. Senders refuse a
  recipient list, a line break in the subject or a header, and headers such as `Bcc`.
- **No messages from strangers.** Anyone can sign up with someone else's address, so names people
  typed can't carry a link: a greeting leaves out a name with a web address in it, inviter and
  organization names lose the dots and slashes that make a link (`Booking.com` reads `Booking com`),
  and all of them are cut to 40 characters.
- **Links you can trust.** Links must be https (http only for localhost) with no user name or
  password. Set `trustedOrigins` and any link outside them is refused before it is sent.
- **No inbox flooding, no account probing.** `limitPerRecipient` caps emails per address: by
  default `max: 5` in a `window` of 3600 seconds. Over the cap it drops the email quietly instead of
  failing, so the response never tells an attacker whether an address has an account. It counts per process:
  keep the endpoint rate limits on too.
- **Secrets stay out of errors.** A failed send throws `EMAIL_SEND_FAILED` with only the
  provider name and the HTTP status as its cause. Response bodies and provider error text are
  never read into errors or logs. Missing API keys fail when the sender is created.
- **No redirects.** HTTP senders don't follow redirects, so a provider URL can't be bounced to
  another host with your key attached.

## Errors

| Code                     | Status | When                                               |
| ------------------------ | ------ | -------------------------------------------------- |
| `EMAIL_LINK_NOT_ALLOWED` | 400    | A link is not https or is outside `trustedOrigins` |
| `EMAIL_INVALID_VALUES`   | 400    | A link, code, number or brand color is missing     |
| `EMAIL_INVALID_LOCALE`   | 400    | A language code or direction is malformed          |
| `EMAIL_INVALID_MESSAGE`  | 400    | An address, header, secret or option is malformed  |
| `EMAIL_SEND_FAILED`      | 502    | The provider refused the email or didn't answer    |

## Related pages

- [Email and password](email-password.md): when each email is sent
- [Passwordless sign-in](passwordless.md): magic links and codes
- [Organizations](organization.md#invitation-emails): invitation emails
