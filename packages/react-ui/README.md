# @authward/react-ui

`@authward/react-ui` gives a React app ready-made, accessible screens for sign-in, account settings
and organizations, with themes, dark mode and right-to-left layout.

## Install

You need React 18 or 19, in the browser or with server rendering, and Node.js 22.18 or later for
your tools. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/react-ui @authward/ui-core @authward/client
# or
npm install @authward/react-ui @authward/ui-core @authward/client
```

`@authward/ui-core` is needed here when you import `resolveAuthPage` or `@authward/ui-core/styles.css`
directly.

## Quick start

`./auth-client` is the file that exports `authClient`. If you don't have one yet, start with the
[`@authward/client` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/client/README.md#quick-start).

```tsx
import { AuthUIProvider, SignIn } from '@authward/react-ui'
import { authClient } from './auth-client'

export function SignInPage() {
  return (
    <AuthUIProvider client={authClient}>
      <SignIn onSignedIn={() => location.assign('/app')} />
    </AuthUIProvider>
  )
}
```

In the Next.js App Router, put `'use client'` at the top of the file. `SignIn` shows the password
form. To show every method your server has on, pass `features`, as [What the server has
on](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/ui.md#what-the-server-has-on)
explains.

`AuthPage` serves every sign-in and account page from one route instead. `session` is what your
server read, or `null`:

```tsx
import { AuthPage } from '@authward/react-ui'
import { resolveAuthPage } from '@authward/ui-core'
import { authClient } from './auth-client'

const route = resolveAuthPage(location.pathname, location.search) // null when there is none
export const view = route ? <AuthPage client={authClient} route={route} session={session} /> : null
```

`resolveAuthPage` has no React in it, so a server component can call it too.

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
- Renders on the server too.
- English, Arabic, French, German, Spanish, and Portuguese, themes for light and dark, your own
  class names per element, your logo, and an `unstyled` mode.
- Strict Content Security Policy support: pass `nonce` to `AuthUIProvider` for the built-in
  `<style>` tag, or pass `unstyled` and import the static stylesheet `@authward/ui-core/styles.css`.

## Documentation

- [Prebuilt UI](https://authward.buildwithsherbo.com/docs/ui/components)
- [Component gallery](https://authward.buildwithsherbo.com/docs/ui/gallery)
- [UI reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/ui.md#react)
- [Example app with Next.js](https://github.com/MoElsherbiny/Authward/tree/main/examples/next-app)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
