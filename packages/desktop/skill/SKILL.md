---
name: authward-desktop
description: "Electron and Tauri: system-browser sign-in with PKCE over a loopback or deep link, and tokens in the OS keychain. Use when adding Authward to an Electron or Tauri app: sign-in in the system browser with a loopback or deep link, and the session token in the OS keychain."
---

# @authward/desktop

`@authward/desktop` signs people in from an Electron or Tauri app: sign-in happens in the user's own
browser with PKCE, as RFC 8252 asks, and the session token stays in the operating system's keychain.

## Install

You need an Electron or Tauri app, Node.js 22.18 or later for its tools, and a server that runs
[`@authward/core`](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).
The root (`@authward/desktop`), `@authward/desktop/react`, and `@authward/desktop/tauri` entries are
runtime-neutral (`platform: 'neutral'`); `@authward/desktop/electron` uses Node.js APIs in the
Electron main process. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/desktop @authward/client
# or
npm install @authward/desktop @authward/client
```

On the server, install `@authward/expo` and `@authward/core`. Desktop and mobile apps share one
server plugin.

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. On the server, turn on bearer sessions and loopback links:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { expo } from '@authward/expo/server'

export const auth = createAuth({
  // ...
  session: { bearer: true },
  plugins: [expo({ loopback: true })],
})
```

2. In Electron's main process, create the client:

```ts
// auth-client.ts
import { join } from 'node:path'
import { createDesktopClient } from '@authward/desktop'
import { loopbackReceiver, safeStorageTokens } from '@authward/desktop/electron'
import { app, safeStorage, shell } from 'electron'
import type { auth } from './auth' // type-only: no server code reaches the app

export const authClient = createDesktopClient<typeof auth>({
  baseURL: 'https://api.example.com',
  tokens: safeStorageTokens(safeStorage, { file: join(app.getPath('userData'), 'session') }),
  receiver: loopbackReceiver(),
  openExternal: (url) => shell.openExternal(url),
})
```

3. Sign in, with a provider your server has in `socialProviders`. Never send the token to the
   renderer:

```ts
const { error } = await authClient.desktop.signInSocial('github')
```

For Tauri, use the receivers and token store from `@authward/desktop/tauri`, as the [desktop
guide](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/desktop.md#tauri) shows.

## What's included

- `@authward/desktop`: `createDesktopClient` and `signInWithSystemBrowser` for RFC 8252
  system-browser sign-in with PKCE (runtime-neutral).
- `@authward/desktop/react`: the same client with a `useSession()` hook (runtime-neutral).
- `@authward/desktop/electron`: `safeStorageTokens` (Electron `safeStorage` keychain) and
  `loopbackReceiver` (local ephemeral loopback server); uses Node.js APIs in the Electron main
  process.
- `@authward/desktop/tauri`: `strongholdTokens`, `deepLinkReceiver`, and `oauthPluginReceiver` for
  Tauri apps (runtime-neutral).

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

- references/desktop.md
- references/expo.md
- references/client.md
