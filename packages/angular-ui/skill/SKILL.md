---
name: authward-angular-ui
description: "Ready-made, accessible Angular sign-in, account and organization screens for Authward, with themes, dark mode and right-to-left support. Use when adding the ready-made Angular sign-in, account and organization screens."
---

# @authward/angular-ui

`@authward/angular-ui` gives an Angular app ready-made, accessible screens for sign-in, account
settings and organizations, with themes, dark mode and right-to-left layout. They are standalone
components that work with or without zone.js.

## Install

You need Angular 21 or 22 (`@angular/core`, `@angular/common`), in the browser or with server
rendering, and Node.js 22.18 or later for your tools. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/angular-ui @authward/client
# or
npm install @authward/angular-ui @authward/client
```

## Quick start

`./auth-client` is the file that exports `authClient`. If you don't have one yet, start with the
[`@authward/client` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/client/README.md#quick-start).

```ts
import { Component } from '@angular/core'
import { AuthUIProvider, SignIn } from '@authward/angular-ui'
import { authClient } from './auth-client'

@Component({
  selector: 'app-sign-in-page',
  imports: [AuthUIProvider, SignIn],
  template: `
    <ag-auth-ui-provider [client]="client">
      <ag-sign-in (signedIn)="go()" />
    </ag-auth-ui-provider>
  `,
})
export class SignInPage {
  protected readonly client = authClient
  protected go(): void {
    location.assign('/app')
  }
}
```

`SignIn` shows the password form. To show every method your server has on, pass `features`, as [What
the server has
on](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/ui.md#what-the-server-has-on)
explains.

For the session signal, route guards and the HTTP interceptor, add
[`@authward/angular`](https://github.com/MoElsherbiny/Authward/blob/main/packages/angular/README.md).

## What's included

- Sign-in: `SignIn` and `SignUp` (password, username, social providers, passkeys, and every other
  method the server has on), `TwoFactor`, `StepUp`, `MagicLink`, `EmailOtp`, `PhoneOtp`, `Sso`,
  `ForgotPassword`, `ResetPassword`, and `VerifyEmail`.
- Google One Tap on `SignIn` and `AuthPage`, off until you set `oneTap`.
- Account and organization: `ProfileSettings`, `ChangeEmail`, `ChangePassword`, `SetPassword`,
  `TwoFactorSetup`, `Passkeys`, `Sessions`, `LinkedAccounts`, `DeleteAccount`, `UserButton`,
  `ApiKeys`, `CreateOrganization`, `OrganizationSwitcher`, `OrganizationMembers`, `InviteMember`,
  and `AcceptInvitation`.
- Requests: `Consent` and `Logout` for the OpenID provider, and `DeviceApproval` for TVs and
  terminals.
- Hosted pages: `AuthPage` shows every one of these from one route, and asks the server what is
  turned on.
- Loads its data in the browser only, so server rendering makes no requests.
- English, Arabic, French, German, Spanish, and Portuguese, themes for light and dark, your own
  class names per element, your logo, and an `unstyled` mode.

## Rules for every change

- Read the secret from AUTH_SECRET. Never write a secret, token or password into code, logs or
  error messages.
- Keep the defaults: secure cookies, CSRF origin checks, rate limits and hashed tokens are on
  for a reason. Turn one off only when the person asks, and say what it costs.
- Check the session on the server for every protected route or action. Hiding a button in the
  browser is not access control.
- Pass user input through the endpoints, which validate it. Never build SQL or queries by hand
  from it.
- Run `npx @authward/cli generate` (or `migrate` for Kysely) after adding a plugin, since plugins
  add tables.

## More

Full docs: https://authward.buildwithsherbo.com/docs. The reference files next to this one hold the API pages:

- references/ui.md
