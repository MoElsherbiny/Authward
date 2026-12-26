# Prebuilt UI

Authward ships ready-made sign-in, account and organization screens for six frameworks. Use them
when you'd rather not build those forms yourself. You can restyle them, copy their source into your
app, or keep only the behavior and draw your own markup.

| Package                | Renders                           | Needs                               |
| ---------------------- | --------------------------------- | ----------------------------------- |
| `@authward/react-ui`   | React screens                     | React 18 or 19                      |
| `@authward/vue-ui`     | Vue screens                       | Vue 3.5                             |
| `@authward/solid-ui`   | Solid screens, without a compiler | Solid 2                             |
| `@authward/svelte-ui`  | Svelte components                 | Svelte 5.46 or newer                |
| `@authward/angular-ui` | Standalone Angular components     | Angular 21 or 22                    |
| `@authward/native-ui`  | React Native screens              | React Native 0.79 to 0.89, React 19 |
| `@authward/ui-core`    | Nothing: it holds the behavior    | No framework                        |

`@authward/ui-core` has a small state machine, called a flow, for each screen. Every kit draws the
same flows, so they behave the same. Each kit has the same 30 screens, with themes, dark mode and
right-to-left layout. Tests check that the Vue, Solid, Svelte and Angular markup is identical to
React's, in English and Arabic.

To see every screen in light, dark and Arabic, with code to copy, open the
[component gallery](https://authward.buildwithsherbo.com/docs/ui/gallery).

**On this page**

- Start: [React](#react), or [every page from one route](#hosted-pages)
- Screens: [sign-in](#sign-in-screens), [account and security](#account-and-security-screens),
  [organizations, members and API keys](#organizations-members-and-api-keys)
- Set up: [what the server has on](#what-the-server-has-on), [Google One Tap](#google-one-tap),
  [the second step](#the-second-step), [sensitive changes](#confirming-a-sensitive-change),
  [provider settings](#provider-settings)
- Look: [theming](#theming), [font](#font), [languages](#languages),
  [Tailwind and shadcn/ui](#tailwind-and-shadcnui), [copy the source](#copy-the-screens-into-your-app)
- Other frameworks: [Vue](#vue), [Solid](#solid), [Svelte](#svelte), [Angular](#angular),
  [React Native](#react-native)
- Reference: [the headless core](#the-headless-core), [accessibility](#accessibility),
  [security](#security)

## React

You need a server and a client: `authClient` is what [`createAuthClient`](client.md) returns.

```sh
pnpm add @authward/react-ui @authward/ui-core
```

```tsx
import { AuthUIProvider, SignIn } from '@authward/react-ui'
import { safeRedirect } from '@authward/ui-core'
import { authClient } from './auth-client'

export function SignInPage() {
  const next = safeRedirect(new URLSearchParams(location.search).get('next'), '/dashboard')
  return (
    <AuthUIProvider
      client={authClient}
      locale={navigator.language}
      links={{ signUp: '/sign-up', forgotPassword: '/forgot-password' }}
      callbackURL={next}
      features={{ providers: [{ id: 'github', label: 'GitHub' }], magicLink: true }}
      theme={{ accent: '#7c3aed', radius: '10px' }}
    >
      <SignIn onSignedIn={() => location.assign(next)} />
    </AuthUIProvider>
  )
}
```

List in `features` only what your server has on, or [ask the server](#what-the-server-has-on).

This example reads `location`, so it runs only in the browser. When your framework renders pages on
the server, use the [hosted pages](#hosted-pages), or pass the page the `next` value from the route's
query string.

The package starts with `'use client'`, so a Next.js server component can render its screens. A page
that passes a callback, such as `onSignedIn`, must be a client component itself.

## Hosted pages

Instead of placing each screen yourself, you can serve every sign-in and settings page from one
route, such as `/auth/sign-in`, `/auth/reset-password` and `/auth/account`. `resolveAuthPage`
in `@authward/ui-core` works out which page an address shows and checks its query string,
and `AuthPage` in every web kit renders the whole page: `AuthPage` in React, Vue, Solid and
Svelte, and `<ag-auth-page>` in Angular.

In Next.js, one optional catch-all route serves them all. The server part picks the page and
checks the session; the client part renders it:

```tsx
// app/auth/[[...path]]/page.tsx
import { getSession } from '@authward/next'
import { authPageRedirect, resolveAuthPage, toAuthPageSession } from '@authward/ui-core'
import { headers } from 'next/headers'
import { notFound, redirect } from 'next/navigation'
import { auth } from '@/lib/auth'
import { AuthScreen } from './auth-screen'

export default async function AuthRoute(props: {
  params: Promise<{ path?: string[] }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const [{ path = [] }, search] = await Promise.all([props.params, props.searchParams])
  const route = resolveAuthPage(path, search, { home: '/dashboard' })
  if (!route) notFound()
  const data = await getSession(auth, await headers())
  // Signed-out people can't open the settings, and signed-in people don't need the sign-in form.
  const elsewhere = authPageRedirect(route, data !== null)
  if (elsewhere) redirect(elsewhere)
  // Only what the screens need reaches the browser.
  return <AuthScreen route={route} session={data && toAuthPageSession(data)} />
}
```

```tsx
// app/auth/[[...path]]/auth-screen.tsx
'use client'
import { AuthPage, type AuthPageRoute, type AuthPageSession } from '@authward/react-ui'
import { useRouter } from 'next/navigation'
import { authClient } from '@/lib/auth-client'

export function AuthScreen(props: { route: AuthPageRoute; session: AuthPageSession | null }) {
  const router = useRouter()
  return (
    <AuthPage
      client={authClient}
      route={props.route}
      session={props.session}
      navigate={(url) => router.push(url)}
      onSessionChange={() => router.refresh()}
    />
  )
}
```

The Next.js example in the repository runs exactly this. Any other framework works the same
way: call `resolveAuthPage` with the address and query, answer "not found" for `null`, and
render `AuthPage` with the route.

| Page                | Shows                                                                | Server needs          |
| ------------------- | -------------------------------------------------------------------- | --------------------- |
| `sign-in`           | `SignIn`, then goes to `?next=`. Also the base path itself           | core                  |
| `sign-up`           | `SignUp`, then goes to `?next=`                                      | core                  |
| `two-factor`        | The second step from `?challenge=`, or goes on to `?next=`           | core                  |
| `forgot-password`   | `ForgotPassword`, with the reset link pointing at `reset-password`   | core                  |
| `reset-password`    | `ResetPassword` with `?token=`                                       | core                  |
| `verify-email`      | `VerifyEmail`, prefilled from `?email=`                              | core                  |
| `magic-link`        | `MagicLink`, prefilled from `?email=`                                | `magicLink`           |
| `email-code`        | `EmailOtp`, then goes to `?next=`                                    | `emailOTP`            |
| `phone-code`        | `PhoneOtp`, then goes to `?next=`                                    | `phoneNumber`         |
| `sso`               | `Sso`, prefilled from `?email=`                                      | `sso` or `saml`       |
| `accept-invitation` | `AcceptInvitation` with `?invitationId=`, before or after signing in | `organization`        |
| `consent`           | `Consent` with `?consent_request=`                                   | `oidcProvider`        |
| `logout`            | `Logout` with `?logout_request=`                                     | `oidcProvider`        |
| `device`            | `DeviceApproval`, prefilled from `?user_code=`                       | `deviceAuthorization` |
| `account`           | Every account setting the server has on                              | core                  |
| `organization`      | The switcher, members of the open one, and create                    | `organization`        |

The pages marked "core" are on by default. Choose your own
list with `pages`, so an address for a page your server can't serve is simply "not found". Keep
`two-factor` in it: that is where every sign-in that left the page comes back, to ask for the
second step, to say in plain words what went wrong, or to go on to `?next=`.

```ts
resolveAuthPage(path, search, {
  basePath: '/login', // default '/auth'
  pages: ['sign-in', 'sign-up', 'magic-link', 'account', 'organization'],
  home: '/dashboard', // where people go when there is no safe ?next=
  allowedOrigins: ['https://app.example.com'], // other origins ?next= may point to
})
```

Without `features`, the page asks the server what is on, and the account page shows exactly
that. Someone who signed up without a password gets "set a password" in place of "change
password". Hide a setting with the `account` prop, such as `account={{ apiKeys: false }}`, which
also takes `renderQr`. Pass `passkey` for the passkey prompts.
In Svelte the QR code is the `qr` snippet, and in Angular it is the `qr` template input.

Someone who opens an invitation, a consent page or a device page signed out gets links to sign in
or sign up, and comes back to the same page after. `?prompt=login` on the sign-in page shows the
form even to someone who is signed in.

The page takes the provider settings too (`locale`, `theme`, `colorScheme`, `nonce` and the
rest), while the links between pages and `callbackURL` come from the route. Each page is a
`<main class="ag-page">` landmark with `data-page` set to its name, so you can style one page
on its own.

## Sign-in screens

Every kit has these, with the same names. "Core" needs no plugin.

| Screen           | What it does                                                               | Server needs          |
| ---------------- | -------------------------------------------------------------------------- | --------------------- |
| `SignIn`         | Every way to sign in that is on, then two-step verification when it is due | core                  |
| `SignUp`         | Social providers, then name, email, password with a strength meter         | core                  |
| `TwoFactor`      | The second step on its own, such as after a redirect                       | `twoFactor`           |
| `ForgotPassword` | Asks for a reset link; the confirmation never says if the account exists   | core                  |
| `ResetPassword`  | Sets a new password from the link's `token`; bad links get their own page  | core                  |
| `MagicLink`      | Emails a sign-in link, with a wait between sends                           | `magicLink`           |
| `EmailOtp`       | Emails a code, then signs in with it                                       | `emailOTP`            |
| `PhoneOtp`       | Sends a code by text message, then signs in with it                        | `phoneNumber`         |
| `Sso`            | Finds a company's sign-in page from a work email                           | `sso` or `saml`       |
| `VerifyEmail`    | Sends the verification email again                                         | core                  |
| `StepUp`         | Asks for the second factor again. The provider shows it by itself          | `twoFactor`           |
| `Consent`        | Which app asks for access, for what, and where the answer goes             | `oidcProvider`        |
| `Logout`         | Asks before it signs someone out for another app                           | `oidcProvider`        |
| `DeviceApproval` | Signs in a TV or a terminal with the code it shows                         | `deviceAuthorization` |

### What the server has on

`SignIn`, `SignUp` and the hosted pages show only what `features` says is on. Without
`features` they offer the password and nothing else. Ask the server once and pass the answer:

```ts
import { fetchFeatures } from '@authward/ui-core'

// GET /api/auth/ui-config. Null when the server can't be asked, so only the password shows.
const features = (await fetchFeatures(authClient)) ?? undefined
```

The answer names providers and turned-on plugins, never keys or secrets. You can also list
features yourself, with only what differs from `defaultFeatures`:

| Feature                                                               | Turns on                                                              |
| --------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `password`, `signUp`                                                  | The password form and sign-up with it. On by default                  |
| `username`                                                            | A username in place of the email, and a username field on sign-up     |
| `providers`                                                           | A button per provider: `{ id, label, icon? }`                         |
| `passkey`                                                             | "Use a passkey", and passkeys in the email field's autofill           |
| `magicLink`, `emailCode`                                              | A sign-in link and a code by email                                    |
| `phoneCode`                                                           | A code by text message                                                |
| `sso`                                                                 | Single sign-on: the kinds to look in, `['sso']`, `['saml']` or both   |
| `trustDeviceDays`                                                     | "Trust this device" for this many days. `0` hides it. 30 when not set |
| `twoFactor`, `apiKeys`, `changeEmail`, `deleteAccount`, `hasPassword` | What the account page shows                                           |

Passkeys also need the browser side, which stays out of your bundle until you ask for it:

```tsx
import { addPasskey, signInWithPasskey } from '@authward/passkey/client'
import { AuthUIProvider } from '@authward/react-ui'
import type { ReactNode } from 'react'

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <AuthUIProvider
      client={authClient}
      features={features}
      passkey={{
        signIn: (options) => signInWithPasskey(authClient, options),
        register: (options) => addPasskey(authClient, options),
      }}
    >
      {children}
    </AuthUIProvider>
  )
}
```

### Google One Tap

`SignIn` can show Google's One Tap prompt while the form shows. It is off until you give it your
Google client id, the same one `google()` has on the server. The id is public:

```tsx
;<SignIn oneTap={{ clientId: GOOGLE_CLIENT_ID }} onSignedIn={() => location.assign(next)} />
```

The hosted `AuthPage` takes the same `oneTap` and uses it on its sign-in page. In Vue it is
`:one-tap="{ clientId }"`, and in Angular `[oneTap]="{ clientId }"`.

| Setting              | Default  | Meaning                                                               |
| -------------------- | -------- | --------------------------------------------------------------------- |
| `clientId`           | required | Your Google client id                                                 |
| `autoSelect`         | `false`  | Signs a returning user in without a press, when only one account fits |
| `cancelOnTapOutside` | `true`   | Closes the prompt when the user clicks elsewhere, such as in a field  |
| `context`            | `signin` | The words of the prompt: `signin`, `signup` or `use`                  |
| `scriptNonce`        | none     | The nonce of your Content Security Policy, for Google's script        |

It ends like every other way to sign in: the second step when one is due, then `onSignedIn`. If the
server refuses, the form says why. Google often skips the prompt, and people close it. Neither is an
error, and nothing shows when the script can't load, so keep Google in `features.providers` for the
normal button. The prompt closes when the screen goes away or someone signs in another way.

With `autoSelect`, someone who signs out with the kit's own button is not signed straight back in:
they see the prompt and pick their account. If you call `authClient.signOut()` yourself, leave
`autoSelect` off on the sign-in page they land on. The hosted page turns `autoSelect` off for
`?prompt=login`, where people must sign in again themselves.

A [Content Security Policy](social.md#native-and-one-tap-sign-in) must allow Google's script. React
Native has no One Tap: use the platform's own Google sign-in and send its ID token to
`signIn.social`, as in [Native and one-tap sign-in](social.md#native-and-one-tap-sign-in).

### The second step

Every way to sign in ends in the same second step when the account has one. It offers each
method the challenge allows (authenticator app, email code, text message, passkey, backup
code), "trust this device" when the server can remember one, and "send again" with a
countdown.

A sign-in that leaves the page, such as at a provider, comes back to `callbackURL`. When a
second step is due the address has `?challenge=` and `?methods=`, and when something went wrong
it has `?error=` on `errorCallbackURL`. The [hosted pages](#hosted-pages) read both. On a page
of your own, read them with `resolveAuthPage`, then show `<TwoFactor challenge={route.challenge} />`
or `<SignIn error={route.error} />`.

### Confirming a sensitive change

Some routes answer `STEP_UP_REQUIRED` or `SESSION_NOT_FRESH`. The provider then opens a dialog
that asks for the second factor or the password, and sends the held request again once the person
confirmed. Nothing typed is lost.

Someone without a password gets a link to sign in again. Set `links.reauthenticate` to a sign-in page
that shows its form to signed-in people too, such as `/auth/sign-in?prompt=login`.

## Account and security screens

Put these on a settings page for a signed-in user. Each one loads its own data and talks to
the server routes named below.

```tsx
import {
  AuthUIProvider,
  ChangePassword,
  DeleteAccount,
  LinkedAccounts,
  Passkeys,
  ProfileSettings,
  Sessions,
  TwoFactorSetup,
} from '@authward/react-ui'
import { addPasskey } from '@authward/passkey/client'

type SessionData = { user: typeof auth.$Infer.User; session: typeof auth.$Infer.Session }

export function SettingsPage({ session }: { session: SessionData }) {
  return (
    <AuthUIProvider client={authClient} links={{ signIn: '/sign-in' }}>
      <ProfileSettings user={session.user} />
      <ChangePassword />
      <Sessions currentSessionId={session.session.id} />
      <LinkedAccounts providers={[{ id: 'github', label: 'GitHub' }]} callbackURL="/settings" />
      <TwoFactorSetup
        enabled={session.user.twoFactorEnabled ?? false}
        renderQr={(uri) => <Qr value={uri} />}
      />
      <Passkeys register={(options) => addPasskey(authClient, options)} />
      <DeleteAccount requirePassword />
    </AuthUIProvider>
  )
}
```

| Screen            | What it does                                                                            | Server needs |
| ----------------- | --------------------------------------------------------------------------------------- | ------------ |
| `ProfileSettings` | Name and picture link; only `https` pictures are accepted                               | core         |
| `ChangePassword`  | Current and new password, strength meter, "sign out of my other devices"                | core         |
| `SetPassword`     | A first password for someone who signed up without one                                  | core         |
| `ChangeEmail`     | Sends a confirmation link; the notice reads the same whether or not the address is free | core         |
| `Sessions`        | Signed-in devices with "This device", sign out one or all others                        | core         |
| `LinkedAccounts`  | Password and connected providers; connect a new one; the last one can't go              | core, social |
| `TwoFactorSetup`  | Turn on with an authenticator app, confirm a code, save backup codes; turn off          | `twoFactor`  |
| `Passkeys`        | List, add, rename and remove passkeys                                                   | `passkey`    |
| `DeleteAccount`   | Typed confirmation word, optional password; says if it is done, planned or awaits email | core         |

Steps that can't be undone, such as signing out a device or removing a passkey, use
`ConfirmButton`: the first press arms it and the second one acts. `TwoFactorSetup` shows the
setup key so people can type it in; pass `renderQr` to draw a QR code with any library.

A screen starts over when a prop its data depends on changes, such as `organizationId`, and keeps
what was typed when nothing really changed.

## Organizations, members and API keys

These need the server's `organization` and `apiKey` plugins. Each screen loads its own data.

```tsx
import {
  AcceptInvitation,
  ApiKeys,
  CreateOrganization,
  OrganizationMembers,
  OrganizationSwitcher,
  UserButton,
} from '@authward/react-ui'

// `session.session.activeOrganizationId` from `getSession` is the open organization.
type TeamPageProps = { session: SessionData; activeOrganizationId: string | null }

export function TeamPage({ session, activeOrganizationId }: TeamPageProps) {
  return (
    <AuthUIProvider client={authClient}>
      <UserButton user={session.user} settingsURL="/settings" onSignOut={() => go('/sign-in')} />
      <OrganizationSwitcher activeOrganizationId={activeOrganizationId} />
      <CreateOrganization />
      <OrganizationMembers currentUserId={session.user.id} roles={['member', 'admin', 'owner']} />
      <ApiKeys />
    </AuthUIProvider>
  )
}
// On the page the invitation email links to, such as /accept-invitation?invitationId=...
;<AcceptInvitation invitationId={searchParams.get('invitationId')} continueURL="/app" />
```

| Screen                 | What it does                                                                        | Server needs   |
| ---------------------- | ----------------------------------------------------------------------------------- | -------------- |
| `OrganizationSwitcher` | Lists organizations with the open one marked; opens another or the personal account | `organization` |
| `CreateOrganization`   | Name and address; the address fills itself from the name until you edit it          | `organization` |
| `OrganizationMembers`  | Members with a role picker and "Save", remove, leave; invite; pending invitations   | `organization` |
| `InviteMember`         | The invite form on its own                                                          | `organization` |
| `AcceptInvitation`     | Shows who invited you and to what, then joins or declines                           | `organization` |
| `ApiKeys`              | Keys by name and first characters; create, turn off, new secret, delete             | `apiKey`       |
| `UserButton`           | Avatar button with a menu: who is signed in, settings link, sign out                | core           |

A new API key, or a new secret after rotating, is shown once with a copy button and is gone
once you press "I copied the key". Lists only ever show a key's first characters.

## Provider settings

Every kit's `AuthUIProvider` takes these. React Native has [a few differences](#react-native).

| Setting             | Default           | Meaning                                                               |
| ------------------- | ----------------- | --------------------------------------------------------------------- |
| `client`            | required          | Any `createAuthClient` result                                         |
| `features`          | password only     | What the server has on, from `fetchFeatures`                          |
| `passkey`           | none              | The browser's passkey prompts: `signIn` and `register`                |
| `locale`, `locales` | `en`              | A code such as `ar-EG`, or a locale from `defineUiLocale`             |
| `colorScheme`       | `system`          | `light`, `dark` or `system`                                           |
| `theme`             | none              | Colors, radius and font, with `light` and `dark` values of their own  |
| `appearance`        | none              | Your class names per element, and your logo                           |
| `links`             | none              | `signIn`, `signUp`, `forgotPassword`, `verifyEmail`, `reauthenticate` |
| `callbackURL`       | none              | Where a sign-in that leaves the page, and email links, come back to   |
| `errorCallbackURL`  | `callbackURL`     | Where they come back to when they fail                                |
| `navigate`          | `location.assign` | Opens another address, such as a provider's page                      |
| `minPasswordLength` | from `features`   | Match the server's setting. 15 when neither says                      |
| `unstyled`          | `false`           | Leave out the built-in stylesheet and style the `ag-*` classes        |
| `nonce`             | none              | A CSP nonce for the built-in `<style>` tag                            |

## Theming

Every color is a CSS variable on `.ag-root`, so you can theme with the `theme` prop or with
your own CSS:

```css
.ag-root {
  --ag-accent: #7c3aed;
  --ag-accent-fg: #fff;
  --ag-radius: 12px;
}
```

| `theme` key        | CSS variable        | Colors                                |
| ------------------ | ------------------- | ------------------------------------- |
| `background`       | `--ag-bg`           | The card                              |
| `foreground`       | `--ag-fg`           | Text                                  |
| `muted`            | `--ag-muted`        | Hints and other quiet text            |
| `border`           | `--ag-border`       | Lines and card edges                  |
| `inputBackground`  | `--ag-input-bg`     | Fields                                |
| `inputBorder`      | `--ag-input-border` | Field outlines                        |
| `accent`           | `--ag-accent`       | Main buttons                          |
| `accentForeground` | `--ag-accent-fg`    | Text on main buttons                  |
| `danger`           | `--ag-danger`       | Errors and delete buttons             |
| `dangerForeground` | `--ag-danger-fg`    | Text on delete buttons                |
| `success`          | `--ag-success`      | Success messages                      |
| `ring`             | `--ag-ring`         | The focus ring                        |
| `radius`           | `--ag-radius`       | Not a color: how round corners are    |
| `font`             | `--ag-font`         | Not a color: the [font](#font) family |

The `theme` prop drops any value with characters that could inject CSS. It names the dropped ones in
a `data-theme-dropped` attribute on `.ag-root`, so a typo is easy to find.

Give `light` and `dark` values of their own, which win over the shared ones:

```tsx
;<AuthUIProvider
  client={authClient}
  theme={{ radius: '10px', light: { accent: '#6d28d9' }, dark: { accent: '#a78bfa' } }}
  appearance={{
    elements: { button: 'rounded-full', card: 'shadow-none' },
    logo: { src: '/logo.svg', alt: 'Acme' },
  }}
>
  {children}
</AuthUIProvider>
```

`appearance.elements` adds your class names to `card`, `logo`, `title`, `subtitle`, `form`,
`field`, `label`, `input`, `hint`, `error`, `alert`, `button`, `link`, `divider` and `dialog`.

The stylesheet is also a plain file, for a strict CSP or to load it yourself with `unstyled`:
`import '@authward/ui-core/styles.css'`.

The default look is neutral and quiet: a white or near-black card, 40-pixel fields and
buttons with a 6-pixel radius, and the Cairo font. Every control has a hover, pressed,
disabled and error look, and a focus ring you can always see, in light and dark. The
show-password control is an eye button inside the field, with class `ag-input-action`, so
you can restyle it with the rest.

### Font

The screens use [Cairo](https://fonts.google.com/specimen/Cairo), which covers Latin and
Arabic in one family. The kits don't download fonts themselves, so no request leaves your
app without you knowing. Load Cairo once, self-hosted from npm:

```sh
pnpm add @fontsource-variable/cairo
```

```ts
// In your app's entry file, or the root layout in Next.js.
import '@fontsource-variable/cairo'
```

Until Cairo loads, or if you skip it, the screens use the system font. To use another
font, set `--ag-font` in your CSS or `font` in the `theme` prop. React Native uses the
system font until you load Cairo, for example with `@expo-google-fonts/cairo`, and pass
its name as `theme.font`, such as `Cairo_500Medium`.

### Languages

English and Arabic ship built in. French, German, Spanish and Portuguese are one import each, so
they cost nothing until you use them:

```tsx
import { uiLocales } from '@authward/ui-core' // English and Arabic
import { fr } from '@authward/ui-core/locales/fr' // also de, es and pt

;<AuthUIProvider client={authClient} locale={navigator.language} locales={[...uiLocales, fr]}>
  {children}
</AuthUIProvider>
```

Arabic screens render right to left, and the layout uses logical CSS properties, so nothing needs
mirroring by hand. Add a language of your own, or change any wording, with `defineUiLocale`:

```ts
import { defineUiLocale, missingKeys } from '@authward/ui-core'

const italian = defineUiLocale({
  code: 'it',
  messages: { 'actions.signIn': 'Accedi', 'labels.password': 'Password' },
})
missingKeys(italian.messages) // every key still in English
```

Your editor completes the keys and flags a misspelled one. A message that counts something can be an
object with a form per plural rule, such as `{ one: '{count} day', other: '{count} days' }`. Keys
you leave out fall back to English. Wording always renders as text, never as HTML.

To contribute a new built-in language to Authward itself, see
[Adding a UI language](../../CONTRIBUTING.md#adding-a-ui-language) in the contributor guide.

### Tailwind and shadcn/ui

The screens draw with CSS variables, so they fit any CSS setup. If you use Tailwind, you can
use the same colors in your own markup, such as `bg-ag-bg`, `text-ag-muted`,
`border-ag-border` and `rounded-ag`.

On Tailwind 4, import the theme after Tailwind:

```css
@import "tailwindcss";
@import "@authward/ui-core/tailwind.css";
```

On Tailwind 3, add the preset:

```ts
import { authwardTailwindPreset } from '@authward/ui-core'

export default { presets: [authwardTailwindPreset], content: ['./src/**/*.tsx'] }
```

If your app uses shadcn/ui, pass `shadcnTheme` and the screens take their colors and radius
from your shadcn variables:

```tsx
import { shadcnTheme } from '@authward/ui-core'
;<AuthUIProvider client={authClient} theme={shadcnTheme}>
  {children}
</AuthUIProvider>
```

Field outlines use your `--muted-foreground` color, because shadcn's `--input` is often too
faint to see against the background. Spread your own values after `shadcnTheme` to change any
of them.

### Copy the screens into your app

If you'd rather own the markup, copy the React screens into your project and change them as
you like:

```bash
npx @authward/cli ui add sign-in sign-up user-button
```

The files land in `components/authward`, with the shared parts they need. They keep using
`@authward/ui-core` for behavior, wording and validation, so the security rules stay the
same. Files you already have are kept unless you add `--overwrite`. See the
[CLI guide](cli.md#ui) for every option.

## Vue

```sh
pnpm add @authward/vue-ui @authward/ui-core
```

```vue
<script setup lang="ts">
import { AuthUIProvider, SignIn } from '@authward/vue-ui'
import { safeRedirect } from '@authward/ui-core'
import { authClient } from './auth-client'

const next = safeRedirect(new URLSearchParams(location.search).get('next'), '/dashboard')
</script>

<template>
  <AuthUIProvider
    :client="authClient"
    locale="ar"
    :links="{ signUp: '/sign-up', forgotPassword: '/forgot-password' }"
  >
    <SignIn @signed-in="location.assign(next)" />
  </AuthUIProvider>
</template>
```

The Vue provider takes the same settings as the React one, and every React screen has a Vue
twin with the same name and props. Callbacks are events in templates: `@signed-in` and
`@sign-out`. To build your own Vue screen on a flow, `useFlowState(flow)` gives a ref that
follows the flow and stops listening when the component unmounts, and `useListState(list)`
also loads the list on mount.

## Solid

```sh
pnpm add @authward/solid-ui @authward/ui-core @solidjs/h
```

```ts
import h from '@solidjs/h'
import { render } from '@solidjs/web'
import { safeRedirect } from '@authward/ui-core'
import { AuthUIProvider, SignIn } from '@authward/solid-ui'
import { authClient } from './auth-client'

const next = safeRedirect(new URLSearchParams(location.search).get('next'), '/dashboard')

render(
  h(
    AuthUIProvider,
    { client: authClient, links: { signUp: '/sign-up', forgotPassword: '/forgot-password' } },
    h(SignIn, { onSignedIn: (_event: unknown) => location.assign(next) }),
  ),
  document.getElementById('app') as HTMLElement,
)
```

In JSX it reads `<AuthUIProvider client={authClient}><SignIn onSignedIn={...} /></AuthUIProvider>`.
Solid has the same screens as React, with the same names and props. One rule comes from
`@solidjs/h`: a function prop with no arguments is read as a reactive value, so give callbacks an
argument when you call them through `h`, as in `(_event) => go('/')`. In JSX this doesn't matter.

`useFlowState(flow)` and `useListState(list)` give signals that follow a flow and stop
listening on cleanup.

`@solidjs/h` makes DOM nodes, so the screens can't render on a server: they render nothing
there. In SolidStart, load them with `clientOnly`.

## Svelte

```sh
pnpm add @authward/svelte-ui @authward/ui-core
```

```svelte
<script lang="ts">
  import { AuthUIProvider, SignIn } from '@authward/svelte-ui'
  import { safeRedirect } from '@authward/ui-core'
  import { authClient } from './auth-client'

  const next = safeRedirect(new URLSearchParams(location.search).get('next'), '/dashboard')
</script>

<AuthUIProvider
  client={authClient}
  links={{ signUp: '/sign-up', forgotPassword: '/forgot-password' }}
>
  <SignIn onsignedin={() => location.assign(next)} />
</AuthUIProvider>
```

The screens are Svelte 5 components built with runes, and need Svelte 5.46 or newer. Svelte
has the same screens as React, with the same names. Callbacks are lowercase props, as Svelte 5
writes events: `onsignedin` and `onsignout`. `useFlowState(flow)` returns an object whose
`current` follows the flow and stops listening when nothing reads it any more, and
`useListState(list)` also loads the list on mount. The package ships its `.svelte` files, so
your own Svelte compiler builds them.

## Angular

```sh
pnpm add @authward/angular-ui @authward/ui-core
```

```ts
import { Component } from '@angular/core'
import { AuthUIProvider, SignIn } from '@authward/angular-ui'
import { safeRedirect } from '@authward/ui-core'
import { authClient } from './auth-client'

@Component({
  selector: 'app-sign-in-page',
  imports: [AuthUIProvider, SignIn],
  template: `
    <ag-auth-ui-provider
      [client]="client"
      [links]="{ signUp: '/sign-up', forgotPassword: '/forgot-password' }"
    >
      <ag-sign-in (signedIn)="go()" />
    </ag-auth-ui-provider>
  `,
})
export class SignInPage {
  protected readonly client = authClient
  protected go(): void {
    location.assign(safeRedirect(new URLSearchParams(location.search).get('next'), '/dashboard'))
  }
}
```

The screens are standalone components built with signal inputs and `OnPush`, and need Angular 21 or
22. They work with or without zone.js. Angular has the same screens as React:

- **Selectors** are the screen's name after `ag-`, such as `ag-sign-in`, `ag-passkeys`,
  `ag-api-keys` and `ag-organization-members`.
- **Settings** are inputs on `<ag-auth-ui-provider>`.
- **Callbacks** are outputs: `(signedIn)` and `(signedOut)`.
- **Layout:** each screen's host is drawn with `display: contents`, so it adds nothing to yours.

To build your own screen on a flow, `flowState(flow)` turns it into a signal that stops listening
when the component is destroyed, and `listState(list)` also loads the list in the browser, so server
rendering makes no requests. `keyedFlow` makes a flow again when an input changes.

The package is built with ng-packagr in partial mode, so your Angular build links it as usual.

## React Native

```sh
pnpm add @authward/native-ui @authward/ui-core
```

```tsx
import { AuthScreen, AuthUIProvider, SignIn } from '@authward/native-ui'
import { router } from 'expo-router'
import { authClient } from './auth-client'

export default function SignInScreen() {
  return (
    <AuthUIProvider
      client={authClient}
      native={authClient.expo}
      features={features}
      links={{ signUp: '/sign-up', forgotPassword: '/forgot-password' }}
      onNavigate={(path) => router.push(path)}
    >
      <AuthScreen>
        <SignIn onSignedIn={() => router.replace('/home')} />
      </AuthScreen>
    </AuthUIProvider>
  )
}
```

The screens use only React Native's own components (`View`, `Text`, `TextInput`, `Pressable`,
`Image`), so they work in Expo and in bare React Native 0.79 to 0.89, with React 19. React Native has
the same screens as React, with the same names and props, but no hosted pages. The provider takes
the same settings as the React one, with these differences:

| Setting      | Meaning                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------ |
| `native`     | The sign-ins only the device can run. Pass `authClient.expo` from `@authward/expo`         |
| `onNavigate` | Moves to a screen of your app, in place of `navigate`                                      |
| `styles`     | Your own styles per element, such as `{ card: { padding: 24 } }`, in place of `appearance` |
| `logo`       | Your logo, with an `https` address                                                         |
| `copyText`   | Copies a secret, for the copy buttons                                                      |

`native` turns on social sign-in, single sign-on, magic links, connected accounts and passkeys. A
phone can't finish those with an address alone, so without `native` they stay hidden. Give every
link that opens your app to `authClient.expo.handleLink(url)`, which finishes a magic link.
`AuthScreen` is a scrolling page that stays clear of the keyboard.

Fields set `textContentType`, `autoComplete` and the right keyboard, so the phone's password manager
and one-time code autofill work. Every control has an accessibility label and role, errors are announced
through a live region, and Arabic flips the layout to right to left.

Two settings matter only on a phone. React Native has no clipboard of its own, so pass
`copyText` to the provider (for example `Clipboard.setStringAsync` from `expo-clipboard`) to
show copy buttons beside a new API key and the two-factor backup codes. Without it the copy
buttons are hidden, and the secret stays selectable so it can still be copied by hand.
`LinkedAccounts` connects a provider with `linkSocial` of `native`; pass `openURL` to open the
provider's page yourself instead. Role and expiry
pickers are drawn as radio groups, which screen readers announce as a choice.

```tsx
import * as Clipboard from 'expo-clipboard'
import { ApiKeys, AuthUIProvider, Sessions } from '@authward/native-ui'

export default function SecurityScreen() {
  return (
    <AuthUIProvider client={authClient} copyText={Clipboard.setStringAsync}>
      <Sessions currentSessionId={session.id} />
      <ApiKeys />
    </AuthUIProvider>
  )
}
```

## The headless core

Use `@authward/ui-core` directly to build screens for any framework, or your own design:

```ts
import { signInFlow } from '@authward/ui-core'

const flow = signInFlow(authClient, { callbackURL: '/app' })
flow.subscribe((state) => render(state)) // state.step, status, values, fieldErrors, error
flow.setField('email', 'ada@example.com')
flow.setField('password', 'correct horse')
await flow.submit() // moves to 'two-factor' or 'done'
```

There are 27 flows and 7 list flows. Each flow moves through its own steps:

| Flow                     | Steps                                                                      |
| ------------------------ | -------------------------------------------------------------------------- |
| `signInFlow`             | `credentials`, `two-factor`, `done`                                        |
| `signInOptionsFlow`      | `options`, `two-factor`, `done`: providers, a passkey and passkey autofill |
| `twoFactorFlow`          | `two-factor`, `done`                                                       |
| `confirmPasswordFlow`    | `form`, `done`                                                             |
| `stepUpFlow`             | `code`, `done`                                                             |
| `signUpFlow`             | `form`, `done`, `check-email`, `signed-up`                                 |
| `forgotPasswordFlow`     | `request`, `sent`                                                          |
| `resetPasswordFlow`      | `form`, `invalid`, `done`                                                  |
| `magicLinkFlow`          | `request`, `sent`                                                          |
| `verifyEmailFlow`        | `request`, `sent`                                                          |
| `emailOtpFlow`           | `address`, `code`, `two-factor`, `done`                                    |
| `phoneOtpFlow`           | `address`, `code`, `two-factor`, `done`                                    |
| `ssoFlow`                | `form`, `leaving`; in an app `two-factor`, `done`                          |
| `consentFlow`            | `loading`, `sign-in`, `ready`, `done`, `invalid`, `error`                  |
| `logoutFlow`             | `loading`, `sign-in`, `ready`, `done`, `invalid`, `error`                  |
| `deviceApprovalFlow`     | `code`, `sign-in`, `review`, `approved`, `denied`                          |
| `profileFlow`            | `form`                                                                     |
| `changePasswordFlow`     | `form`                                                                     |
| `setPasswordFlow`        | `form`, `done`                                                             |
| `changeEmailFlow`        | `form`, `sent`                                                             |
| `twoFactorSetupFlow`     | `off`, `enable`, `scan`, `backup`, `on`, `disable`, `regenerate`           |
| `deleteAccountFlow`      | `form`, `sent`, `scheduled`, `deleted`                                     |
| `createOrganizationFlow` | `form`, `done`                                                             |
| `inviteMemberFlow`       | `form`                                                                     |
| `acceptInvitationFlow`   | `loading`, `sign-in`, `ready`, `accepted`, `rejected`, `invalid`, `error`  |
| `createApiKeyFlow`       | `form`, `created`                                                          |
| `accountMenuFlow`        | `signedIn`, `signedOut`                                                    |

`state.resendIn` counts the seconds until another send is allowed, and `state.error.retryIn` the
seconds of a rate limit. `retryText` and `errorText` turn both into wording.

List flows (`sessionsFlow`, `linkedAccountsFlow`, `passkeysFlow`, `organizationsFlow`,
`membersFlow`, `invitationsFlow`, `apiKeysFlow`) hold `items`, a `pending` id
while an action runs, and `load()` to fetch again.

Each flow's state holds message keys, not text, so a view picks the wording with
`translate(locale, key, values)`.

## Accessibility

The screens aim at WCAG 2.2 AA:

- Every input has a visible label tied to it, and errors are linked with `aria-describedby`
  and `aria-invalid`.
- Errors are announced at once (`role="alert"`); notices are announced politely
  (`role="status"`).
- When the step changes, focus moves to the new heading or the first field.
- Focus is always visible and buttons are at least 40 pixels tall.
- The built-in colors meet AA in light and dark: 4.5:1 for text, and 3:1 for input outlines
  and the focus ring, so empty fields stay easy to find. If you change `inputBackground`, keep
  `inputBorder` at 3:1 against it. A test works out every pair the WCAG way.
- The spinner and meter stop moving when the device asks for reduced motion.
- Inputs carry the right `autocomplete` values (`username`, `current-password`,
  `new-password`, `one-time-code`), so password managers and SMS autofill work.
- The screens of every kit are checked with [axe](https://github.com/dequelabs/axe-core) in light and
  dark, in English and Arabic. Color contrast is the one rule axe can't run without a real page, so
  the color test above covers it.

## Security

### On every screen

- **No double submits.** A second submit while one is in flight is refused, and an answer that
  arrives after `reset()` is ignored.
- **Secrets don't linger.** Passwords and codes are cleared from state once used, and a wrong
  code is cleared so it is typed again.
- **No raw server text.** Errors become message keys; server messages and thrown errors never
  reach the screen.
- **Checks before sending.** Fields are validated first, and nothing is sent while one fails.
  The server still makes every final decision.
- **Waits between sends.** Resending a link or code waits 30 to 60 seconds, so a button can't
  be used to flood an inbox. The server's rate limits still apply.
- **No account enumeration.** The forgot-password and resend screens say the same thing
  whether or not the account exists.
- **Safe redirects.** `safeRedirect` keeps a post-sign-in `?next=` on your own site: only
  same-origin paths and origins you list pass, so `//evil.com`, `javascript:` and
  `/\tevil.com` all fall back.
- **Safe links and styles.** Navigation links refuse `javascript:` and protocol-relative
  addresses, and theme values that could inject CSS are dropped.
- **The server decides who can do what.** Role pickers, remove and invite buttons only save
  a round trip; the server checks membership and permissions on every request, so a hidden
  button is never the only guard.
- **One rule set for every framework.** The theme filter, the safe-link check and the stylesheet live
  in `@authward/ui-core`, so the kits can't drift apart on them.
- **Text stays text.** Every kit renders text as text. Vue, React and Svelte put exactly one thing in
  as HTML, our own constant stylesheet. Solid only ever creates text nodes. Angular binds text and
  attributes, never `innerHTML`, and adds the stylesheet through its renderer with your CSP nonce.

### On hosted pages and links

- **Only the pages you listed.** `resolveAuthPage` answers `null` for any page you didn't list, any
  extra path segment and any address outside the base path. It refuses a base path that isn't plain
  letters, digits, `-`, `_` and `/`.
- **The query string is checked.** `?next=` goes through `safeRedirect` and never points back at a
  sign-in page. `?token=` and `?invitationId=` are dropped when too long, and `?email=` unless it is
  an address. `?challenge=` keeps only methods it knows. `?error=` becomes one of our own messages
  and is never shown as it came.
- **Settings need a session** on the server. With none, the page sends people to sign in and back.
- **Malformed reset tokens** go straight to the invalid-link page without a request.
- **An app says who it is before it gets access.** The consent page warns about apps nobody
  checked and about programs on the person's own device, and shows where the answer goes. The
  sign-out page asks first, since any site can link to it. The device page never approves from a
  link alone, and shows when and from which address the request came.

### On account and organization screens

- **Settings can't lock people out.** The current device can't be signed out from the list
  (sign out instead), and the last sign-in method can't be removed.
- **Second press for risky steps.** Signing out devices, removing passkeys and sign-in
  methods all need a second press, and account deletion needs a typed word.
- **Setup secrets stay short-lived.** The authenticator link is checked before use, the setup
  key and backup codes live only in memory, and both are dropped when the step ends.
- **Provider links are checked.** Connecting a provider only opens an `https` address the
  server returned, for a provider id made of letters, digits and dashes.
- **Device names come from a fixed list**, never from the raw browser text a session stored.
- **Ids and roles are checked first.** Organization and invitation ids must look like ids, and
  a role must be one of the roles you offer, before anything is sent. A malformed invitation
  link shows "doesn't work" without a request.
- **You can't remove yourself by mistake.** Your own row offers "Leave" instead of "Remove",
  and both need a second press. The server keeps the last owner from leaving.
- **API key secrets are shown once.** A new secret lives only on the "copy your key" step and
  is never stored in the list's state; lists show only the first characters. Expiry comes from
  a fixed list of 7, 30, 90 or 365 days, or none.
- **Pictures must be `https`.** Organization logos and member pictures that aren't plain
  `https` links fall back to initials, and pictures load with `referrerpolicy="no-referrer"`.
- **Sign out ends the session on the server first**, then tells other tabs.

### On React Native

- **React Native opens only what is safe.** Links inside your app go through your
  `onNavigate`; links outside it open only when they are `https`, through `Linking` or your
  own `openURL`. Other links are hidden, theme values go through the same filter as the web
  screens, and pictures load only from `https` addresses.
- **React Native secrets stay on screen only.** A new API key and backup codes are shown once as
  selectable text, copied only through the `copyText` function you pass, and dropped when
  the step ends. Code fields cap their length and turn off autocorrect and capitals.

## Related pages

- [Typed client](client.md): `createAuthClient`, which every kit needs
- [Email and password](email-password.md), [passkeys](passkey.md) and [social sign-in](social.md):
  turn the ways to sign in on
- [Organizations](organization.md) and [API keys](api-key.md): the plugins behind those screens
- [CLI](cli.md#ui): every option of `ui add`
