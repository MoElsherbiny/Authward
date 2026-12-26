---
name: authward-expo
description: "React Native and Expo: tokens in secure storage, system-browser sign-in with PKCE, passkeys, biometric unlock and foreground refresh. Use when adding Authward to a React Native or Expo app: secure token storage, social sign-in in the system browser, passkeys, the biometric lock or foreground refresh."
---

# @authward/expo

`@authward/expo` signs people in from a React Native or Expo app: it keeps the session token in the
device's secure storage and runs social sign-in in the system browser with PKCE, a check that only
your app can finish the sign-in.

## Install

You need an Expo or React Native app on iOS or Android, and a server that runs
[`@authward/core`](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start)
on Node.js 22.18 or later, or another [supported
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The
[compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/expo @authward/client
# or
npm install @authward/expo @authward/client
```

In the app, add the Expo modules it uses:

```bash
npx expo install expo-secure-store expo-web-browser expo-crypto
```

On the server, install `@authward/expo` and `@authward/core`.

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. On the server, turn on bearer sessions and allow your app's URL scheme:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { expo } from '@authward/expo/server'

export const auth = createAuth({
  // ...
  session: { bearer: true },
  plugins: [expo({ schemes: ['myapp'] })],
})
```

2. In the app, create the client:

```ts
// auth-client.ts
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import * as WebBrowser from 'expo-web-browser'
import { AppState } from 'react-native'
import { expoCrypto, secureStoreTokens } from '@authward/expo'
import { createExpoClient } from '@authward/expo/react'
import type { auth } from './auth' // type-only: no server code reaches the app

export const authClient = createExpoClient<typeof auth>({
  baseURL: 'https://api.example.com',
  tokens: secureStoreTokens(SecureStore),
  callbackURL: 'myapp://auth/callback',
  browser: WebBrowser,
  crypto: expoCrypto(Crypto),
  appState: AppState,
})
```

3. Sign in, with a provider your server has in `socialProviders`:

```ts
const { error } = await authClient.expo.signInSocial('github')
```

## What's included

- `@authward/expo`: `createExpoClient` (social, SSO, passkey and magic-link sign-in, provider
  linking), `secureStoreTokens`, `expoCrypto`, `signInWithBrowser`, native passkey helpers
  (`addNativePasskey`, `signInWithNativePasskey`), `createBiometricLock`, and `watchForeground`
  session refresh.
- `@authward/expo/react`: the same client with a `useSession()` hook.
- `@authward/expo/server`: `expo()` plugin for PKCE one-time code exchange, allowed custom URL
  schemes, and desktop loopback support.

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

- references/expo.md
- references/client.md
