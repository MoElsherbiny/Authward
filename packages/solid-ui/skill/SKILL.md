---
name: authward-solid-ui
description: "Ready-made, accessible Solid sign-in, account and organization screens for Authward, with themes, dark mode and right-to-left support. No compiler needed. Use when adding the ready-made Solid sign-in, account and organization screens."
---

# @authward/solid-ui

`@authward/solid-ui` gives a Solid 2 app ready-made, accessible screens for sign-in, account
settings and organizations, with themes, dark mode and right-to-left layout. It needs no JSX
compiler.

## Install

You need Solid 2 (`solid-js` 2.0.6 and `@solidjs/web` 2.0.4, or a later 2.x), and Node.js 22.18 or
later for your tools. The screens render in the browser only. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/solid-ui @authward/client
# or
npm install @authward/solid-ui @authward/client
```

For the non-JSX example below, also install `@solidjs/h`. Leave it out if you write JSX.

## Quick start

`./auth-client` is the file that exports `authClient`. If you don't have one yet, start with the
[`@authward/client` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/client/README.md#quick-start).

```ts
import h from '@solidjs/h'
import { render } from '@solidjs/web'
import { AuthUIProvider, SignIn } from '@authward/solid-ui'
import { authClient } from './auth-client'

render(
  h(
    AuthUIProvider,
    { client: authClient },
    h(SignIn, { onSignedIn: (_event: unknown) => location.assign('/app') }),
  ),
  document.getElementById('app') as HTMLElement,
)
```

With `h(...)`, give every callback an argument, as above. Without one, Solid reads the function as a
reactive value. In JSX this doesn't matter.

`SignIn` shows the password form. To show every method your server has on, pass `features`, as [What
the server has
on](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/ui.md#what-the-server-has-on)
explains.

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
- `@solidjs/h` makes DOM nodes, so on a server the screens render nothing: load them in the browser,
  such as with SolidStart's `clientOnly`.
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
