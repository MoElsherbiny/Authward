# React Native and Expo

`@authward/expo` signs people in from a React Native or Expo app. The session token lives in
the device's secure storage (Keychain on iOS, Keystore on Android), social sign-in runs in the
system browser with PKCE, and the app can sign in with passkeys, lock behind Face ID or a
fingerprint, and refresh the session when it returns to the foreground.

In the app:

```sh
pnpm add @authward/expo @authward/client
npx expo install expo-secure-store expo-web-browser expo-crypto
```

On the server, which needs the plugin from the same package:

```sh
pnpm add @authward/core @authward/expo
```

`expo-local-authentication` is needed only for the biometric lock, and a native passkey module
such as `react-native-passkey` only for passkeys.

## Server

Turn on bearer sessions and add the plugin. List the app's custom scheme, or use a universal
link on a trusted origin.

```ts
import { createAuth } from '@authward/core'
import { expo } from '@authward/expo/server'

export const auth = createAuth({
  // ...
  trustedOrigins: ['https://example.com'],
  session: { bearer: true },
  plugins: [expo({ schemes: ['myapp'] })],
})
```

| Option          | Default | What it does                                                                                                    |
| --------------- | ------- | --------------------------------------------------------------------------------------------------------------- |
| `schemes`       | none    | Custom URL schemes the sign-in may return to, such as `myapp`                                                   |
| `codeExpiresIn` | `60`    | Seconds the app has to exchange its one-time code, from 10 to 300                                               |
| `twoFactorPage` | none    | A web page that finishes two-factor sign-in before going back to the app                                        |
| `loopback`      | `false` | Also allow desktop apps' `http://127.0.0.1:<port>` and `http://[::1]:<port>` links ([Desktop apps](desktop.md)) |

`twoFactorPage` must be on a trusted origin. It gets `challenge` (the method to show first), `methods`
(all of them, with commas between) and `next` in the query. After the second step it sends the browser
to `next`, which goes back to the app.

The plugin refuses to start without `session.bearer`. Schemes such as `http`, `https`,
`javascript`, `data`, `file` and `intent` are refused, because they would send the code to a
web page or run it.

## App

```ts
// lib/auth.ts
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import * as WebBrowser from 'expo-web-browser'
import { AppState } from 'react-native'
import { expoCrypto, secureStoreTokens } from '@authward/expo'
import { createExpoClient } from '@authward/expo/react'
import type { auth } from '../server/auth' // type-only

export const authClient = createExpoClient<typeof auth>({
  baseURL: 'https://api.example.com',
  tokens: secureStoreTokens(SecureStore),
  callbackURL: 'myapp://auth/callback',
  browser: WebBrowser,
  crypto: expoCrypto(Crypto),
  appState: AppState,
})
```

Use it like any typed client: `authClient.signIn.email(...)`, the `authClient.useSession()`
hook, and every plugin route. The hook comes with `createExpoClient` from `@authward/expo/react`;
the one from `@authward/expo` is the same client without React. The token goes in an
`Authorization: Bearer` header, and only to `baseURL`'s origin.

React Native keeps cookies by itself and sends no `Origin` header. So the client asks for no
cookies at all: it marks its requests with `x-authward-client: native`, and the server then reads
no cookie and sets none. What a browser would keep in a short-lived cookie, such as a pending
two-factor step, travels in the `x-authward-state` and `set-auth-state` headers. Because nothing
is added to such a request by the device, it needs no Origin check.

| Option        | What it does                                                        |
| ------------- | ------------------------------------------------------------------- |
| `baseURL`     | The auth server's absolute origin                                   |
| `tokens`      | Where the token lives: `secureStoreTokens(SecureStore)`             |
| `callbackURL` | The app link the browser and emailed links return to                |
| `browser`     | `expo-web-browser`, for social sign-in                              |
| `crypto`      | `expoCrypto(Crypto)`, or the platform's Web Crypto when it has one  |
| `appState`    | React Native's `AppState`, to refresh the session in the foreground |
| `passkey`     | A native passkey module, for passkey sign-in                        |

### Social sign-in

```ts
const { error } = await authClient.expo.signInSocial('github')
if (error?.code === 'SIGN_IN_CANCELLED') return
```

1. The app makes a PKCE verifier and sends only its SHA-256 challenge.
2. The system browser signs in with the provider. The server keeps the flow in an encrypted
   cookie in that browser, not in the app.
3. The server sends the app a one-time code that lasts `codeExpiresIn` seconds. The browser is
   never signed in: someone who is signed in to your website there stays signed in.
4. The app exchanges the code with its verifier for a session token, which goes into secure
   storage.

A code works once, even when the verifier is wrong, and the exchange is rate limited. A
universal link (`https://example.com/auth/callback`) is the safest return address, because
another app can claim the same custom scheme. PKCE stops that app from using a stolen code,
but a universal link stops it from receiving one.

| Error code             | When                                                                 |
| ---------------------- | -------------------------------------------------------------------- |
| `SIGN_IN_CANCELLED`    | The person closed the browser                                        |
| `INVALID_CALLBACK`     | The browser came back to another link, or with no code               |
| `TWO_FACTOR_REQUIRED`  | The account has two-factor sign-in and no `twoFactorPage` is set     |
| `NOT_CONFIGURED`       | `browser`, `callbackURL` or `crypto` was not passed                  |
| `BROWSER_FAILED`       | The system browser could not be opened                               |
| `TOKEN_STORAGE_FAILED` | The device can't save the token. The new session is signed out again |

Provider errors such as `ACCESS_DENIED` come back as they are, in capitals.

`authClient.expo.signInSso('ada@acme.com')` works the same way for the [SSO](sso.md) connection of
a work email.

### Linking a provider

```ts
const { error } = await authClient.expo.linkSocial('github')
```

The app asks the server for a sealed flow with its own token, so the browser needs no session.
Nothing is linked until the app redeems the result with its PKCE verifier. Linking follows the
same step-up rules as on the web.

### Magic links

With the [magic link](passwordless.md) plugin on the server, the emailed link can end in the app:

```ts
await authClient.expo.signInMagicLink({ email: 'ada@example.com' })

// Where the app receives links, such as with Linking.useLinkingURL():
const result = await authClient.expo.handleLink(url)
if (result && !result.error) router.replace('/home')
```

`handleLink` answers `null` for links that are not its own, so you can give it every link. The app
remembers what it needs for an hour through the token store, also after a restart. A link opened
on another device can't sign that device in.

### Storage

```ts
secureStoreTokens(SecureStore, {
  key: 'authward.session_token',
  requireAuthentication: false,
  authenticationPrompt: 'Unlock to continue',
})
```

The token is stored with `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, so it is never backed up or moved to
another device, and can't be read while the phone is locked. Set `requireAuthentication` to ask
for Face ID or a fingerprint on every read. It is read from disk once, then kept in memory.
Sign-out, and a session the server no longer knows, both clear it. `memoryTokens()` keeps it in
memory only, for tests.

### Biometric lock

```ts
import * as LocalAuthentication from 'expo-local-authentication'
import { createBiometricLock } from '@authward/expo'

export const lock = createBiometricLock({
  localAuth: LocalAuthentication,
  appState: AppState,
  lockAfter: 300,
  allowPasscode: true,
})

await lock.unlock('Unlock Acme')
lock.subscribe((locked) => setLocked(locked))
```

The lock starts locked, and locks again after `lockAfter` seconds in the background. With
`allowPasscode: false` it never falls back to the device passcode, and stays locked when no
fingerprint or face is enrolled. The lock hides the app's screens; the server session stays
valid until it expires or the person signs out.

### Passkeys

```ts
import Passkey from 'react-native-passkey'

const authClient = createExpoClient<typeof auth>({ ...options, passkey: Passkey })

await authClient.expo.addPasskey('iPhone') // for the signed-in user
await authClient.expo.signInWithPasskey()
await authClient.expo.signInWithPasskey({ use: 'two-factor' }) // as the second step of a sign-in
```

`use: 'step-up'` confirms a sensitive change instead. A prompt that fails or is closed answers
`PASSKEY_PROMPT_FAILED`.

These use the [passkey plugin](passkey.md) routes. The app's domain has to be associated with
the server's `rpID` (an `apple-app-site-association` file on iOS and `assetlinks.json` on
Android).

### Foreground refresh

With `appState`, the session is fetched again each time the app returns to the foreground, so a
session revoked on another device signs the app out. `authClient.expo.dispose()` stops
watching.

## Security notes

- The verifier never leaves the app; the browser only sees its challenge.
- The browser's session cookie is never written by an app sign-in. The temporary session lives in
  its own sealed cookie and ends as soon as the code is issued, so only the app holds a session.
- A session that was in the browser before is never handed over.
- The device's cookie jar is neither read nor filled, so the token exists only in secure storage.
- The flow cookie is encrypted, lasts 10 minutes, and is deleted on use.
- Error codes from the provider are cut to letters, digits and underscores before they reach
  the app link.

## Related pages

- [Prebuilt UI](ui.md#react-native): `@authward/native-ui` screens for Expo and React Native
- [Desktop apps](desktop.md): Electron and Tauri system-browser sign-in
- [Passkeys](passkey.md): configuring `rpID` and domain association files
