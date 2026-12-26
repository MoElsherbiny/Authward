# @authward/email-templates

`@authward/email-templates` writes and sends the emails of an Authward app, such as verification
links, password resets and sign-in codes, in English and Arabic, through the email provider you
already use.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The
[compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/email-templates @authward/core
# or
npm install @authward/email-templates @authward/core
```

## Quick start

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { authEmails, limitPerRecipient, resendSender } from '@authward/email-templates'

const emails = authEmails({
  appName: 'Acme',
  from: 'Acme <no-reply@example.com>',
  send: limitPerRecipient(resendSender({ apiKey: process.env.RESEND_API_KEY! })),
  trustedOrigins: ['https://example.com'],
})

export const auth = createAuth({
  // ...
  emailAndPassword: {
    enabled: true,
    sendResetPassword: emails.sendResetPassword,
    sendSecurityNotice: emails.sendSecurityNotice,
  },
  emailVerification: { sendVerificationEmail: emails.sendVerificationEmail },
})
```

`emails` also has the callbacks for magic links, codes, invitations, new-device alerts and account
deletion. Pass each one to the plugin or option that sends that email.

## What's included

- `authEmails(options)` and `renderEmail(...)`: ready-made callbacks and HTML/text templates for
  verification, password reset, magic links, email OTP, email change, account deletion, and
  invitations.
- Built-in locales (`en`, `ar` with RTL layout) plus `defineLocale` and `localeFromRequest` for
  custom translations.
- Senders for major providers: `resendSender`, `sendgridSender`, `postmarkSender`, `sesSender`,
  `nodemailerSender`, `cloudflareEmailSender`, and `cloudflareBindingSender`.
- `limitPerRecipient` wrapper and safe HTML/link escaping (`escapeHtml`, `safeLink`).

## Documentation

- [Email templates](https://authward.buildwithsherbo.com/docs/plugins/email-templates)
- [Email reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/email-templates.md)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
