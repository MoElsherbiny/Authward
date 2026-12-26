# @authward/svelte-ui

`@authward/svelte-ui` gives a Svelte 5 app ready-made, accessible screens for sign-in, account
settings and organizations, with themes, dark mode and right-to-left layout.

## Install

You need Svelte 5.46 or a later 5.x, in the browser or with server rendering such as SvelteKit, and
Node.js 22.18 or later for your tools. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/svelte-ui @authward/client
# or
npm install @authward/svelte-ui @authward/client
```

## Quick start

`./auth-client` is the file that exports `authClient`. If you don't have one yet, start with the
[`@authward/client` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/client/README.md#quick-start).

```svelte
<script lang="ts">
  import { AuthUIProvider, SignIn } from '@authward/svelte-ui'
  import { authClient } from './auth-client'
</script>

<AuthUIProvider client={authClient}>
  <SignIn onsignedin={() => location.assign('/app')} />
</AuthUIProvider>
```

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
- Renders on the server too, such as in SvelteKit.
- English, Arabic, French, German, Spanish, and Portuguese, themes for light and dark, your own
  class names per element, your logo, and an `unstyled` mode.

## Documentation

- [Prebuilt UI](https://authward.buildwithsherbo.com/docs/ui/components)
- [Component gallery](https://authward.buildwithsherbo.com/docs/ui/gallery)
- [UI reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/ui.md#svelte)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
