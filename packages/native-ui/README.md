# @authward/native-ui

`@authward/native-ui` gives a React Native or Expo app ready-made, accessible screens for sign-in,
account settings and organizations, with themes, dark mode and right-to-left layout. It uses only
React Native's own components.

## Install

You need React 19 and React Native 0.79 to 0.89, with or without Expo, and Node.js 22.18 or later
for your tools. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/native-ui @authward/client @authward/expo
# or
npm install @authward/native-ui @authward/client @authward/expo
```

`@authward/expo` stores the session on the device and signs in through the system browser. Without
it, the screens hide social sign-in, single sign-on, magic links, account linking and passkeys,
because a phone can't finish them alone.

## Quick start

`./auth-client` exports `authClient`, made with `createExpoClient` as in the [`@authward/expo` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/expo/README.md#quick-start).
This screen uses Expo Router:

```tsx
import { AuthScreen, AuthUIProvider, SignIn } from '@authward/native-ui'
import { router } from 'expo-router'
import { authClient } from './auth-client'

export default function SignInScreen() {
  return (
    <AuthUIProvider
      client={authClient}
      native={authClient.expo}
      onNavigate={(path) => router.push(path)}
    >
      <AuthScreen>
        <SignIn onSignedIn={() => router.replace('/home')} />
      </AuthScreen>
    </AuthUIProvider>
  )
}
```

`SignIn` shows the password form. To show every method your server has on, pass `features`, as [What
the server has
on](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/ui.md#what-the-server-has-on)
explains.

## What's included

- Sign-in: `SignIn` and `SignUp` (password, username, social providers, passkeys, and every other
  method the server has on), `TwoFactor`, `StepUp`, `MagicLink`, `EmailOtp`, `PhoneOtp`, `Sso`,
  `ForgotPassword`, `ResetPassword`, and `VerifyEmail`.
- Account and organization: `ProfileSettings`, `ChangeEmail`, `ChangePassword`, `SetPassword`,
  `TwoFactorSetup`, `Passkeys`, `Sessions`, `LinkedAccounts`, `DeleteAccount`, `UserButton`,
  `ApiKeys`, `CreateOrganization`, `OrganizationSwitcher`, `OrganizationMembers`, `InviteMember`,
  and `AcceptInvitation`.
- Requests: `Consent` and `Logout` for the OpenID provider, and `DeviceApproval` for TVs and
  terminals.
- `AuthScreen`, a scrolling page that stays clear of the keyboard, and a confirmation prompt that
  opens when the server asks for one.
- Pass `native={authClient.expo}` from `@authward/expo` to turn on social sign-in, single sign-on,
  magic links, account linking, and passkeys. Without it they stay hidden, because a phone can't
  finish them alone.
- Pass `copyText` (for example `Clipboard.setStringAsync` from `expo-clipboard`) to show copy
  buttons for new API keys and backup codes.
- English, Arabic, French, German, Spanish, and Portuguese, themes for light and dark, your own
  styles per element, and your logo.

## Documentation

- [Prebuilt UI](https://authward.buildwithsherbo.com/docs/ui/components)
- [Component gallery](https://authward.buildwithsherbo.com/docs/ui/gallery)
- [UI reference](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/ui.md#react-native)
- [All Authward docs](https://authward.buildwithsherbo.com/docs)
- [Contributing](https://github.com/MoElsherbiny/Authward/blob/main/CONTRIBUTING.md)

## License

MIT
