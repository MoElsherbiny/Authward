# Desktop apps: Electron and Tauri

`@authward/desktop` signs users in from Electron and Tauri apps the way RFC 8252 asks native
apps to: in the user's own browser, never in a web view the app controls. The browser comes back
to the app through a loopback link or a deep link, and the app trades the one-time code it gets
for a session token with a PKCE verifier that never leaves the app. The token is kept in the
operating system's keychain and sent as a bearer token.

```sh
pnpm add @authward/desktop @authward/client # in the app
pnpm add @authward/core @authward/expo      # on the server
```

## Server

Desktop apps use the same server plugin as mobile apps. Turn on loopback links for Electron, or
for Tauri with `tauri-plugin-oauth`. Deep links only need the app's scheme.

```ts
import { createAuth } from '@authward/core'
import { expo } from '@authward/expo/server'

export const auth = createAuth({
  // ...
  session: { bearer: true },
  plugins: [expo({ schemes: ['myapp'], loopback: true })],
})
```

With `loopback: true` the plugin accepts `http://127.0.0.1:<port>/...` and
`http://[::1]:<port>/...`, with any port, as RFC 8252 section 7.3 describes. It always refuses
`localhost`, because a hosts file or DNS can point that name at another machine, and it refuses
loopback links without a port, with a user name or password, or written in another form such as
`http://2130706433:5000`.

## Electron

Everything runs in the main process. Pass the renderer only what it needs over IPC, never the
token.

```ts
import { app, safeStorage, shell } from 'electron'
import { join } from 'node:path'
import { createDesktopClient } from '@authward/desktop'
import { loopbackReceiver, safeStorageTokens } from '@authward/desktop/electron'
import type { auth } from '../server/auth' // type-only

export const authClient = createDesktopClient<typeof auth>({
  baseURL: 'https://api.example.com',
  tokens: safeStorageTokens(safeStorage, { file: join(app.getPath('userData'), 'session') }),
  receiver: loopbackReceiver(),
  openExternal: (url) => shell.openExternal(url),
})

const { error } = await authClient.desktop.signInSocial('github')
```

`loopbackReceiver(options)` listens for one sign-in at a time:

| Option    | Default       | What it does                                              |
| --------- | ------------- | --------------------------------------------------------- |
| `host`    | `'127.0.0.1'` | `'127.0.0.1'` or `'::1'`                                  |
| `timeout` | `300`         | Seconds to wait for the browser                           |
| `message` | a short line  | The text the browser shows once it has handed the code on |

It picks a free port, puts 128 random bits in the path, answers only one `GET` to that exact
path and host, and closes as soon as it has the link or the time runs out. Any other request
gets a 404. The page it shows has a `default-src 'none'` content security policy and is never
cached.

`safeStorageTokens(safeStorage, { file })` keeps the token encrypted with Electron's
`safeStorage` (Keychain on macOS, DPAPI on Windows, the secret service on Linux) in a file only
the user can read. It refuses to save when there is no real keychain, such as Linux without
GNOME Keyring or KWallet, rather than writing a token that anyone who copies the file could use.
A file it cannot decrypt counts as signed out and is removed.

## Tauri

Use `tauri-plugin-oauth` for a loopback link, or `@tauri-apps/plugin-deep-link` for the app's
own scheme. Keep the token in Stronghold.

```ts
import { createDesktopClient } from '@authward/desktop'
import { deepLinkReceiver, oauthPluginReceiver, strongholdTokens } from '@authward/desktop/tauri'
import { onOpenUrl } from '@tauri-apps/plugin-deep-link'
import { openUrl } from '@tauri-apps/plugin-opener'
import * as oauth from '@fabianlars/tauri-plugin-oauth'
import type { auth } from '../server/auth' // type-only

export const authClient = createDesktopClient<typeof auth>({
  baseURL: 'https://api.example.com',
  tokens: strongholdTokens(store, { save: () => stronghold.save() }),
  receiver: oauthPluginReceiver(oauth),
  // or: deepLinkReceiver({ callbackURL: 'myapp://auth/callback', onOpenUrl }),
  openExternal: openUrl,
})
```

`stronghold` is your loaded vault, and `store` a store from one of its clients, both from
`@tauri-apps/plugin-stronghold`.

`oauthPluginReceiver` adds a random path to the plugin's port and ignores anything else that
reaches it. `deepLinkReceiver` ignores links to other paths. On Windows and Linux, add the
single-instance plugin so the link reaches the running app.

## Client

`createDesktopClient` returns the typed client, with `desktop` on top:

| Member                       | What it does                                            |
| ---------------------------- | ------------------------------------------------------- |
| `desktop.signInSocial(name)` | Signs in through the system browser and keeps the token |
| `desktop.signInSso(email)`   | The same, through the SSO connection of a work email    |
| `desktop.linkSocial(name)`   | Links a provider to the signed-in user                  |
| `desktop.hasToken()`         | True when a token is stored, without a network call     |
| `desktop.dispose()`          | Stops watching the session                              |

The user's own browser is only passed through: whoever is signed in to your website there stays
signed in, and no session is left behind. With React, import `createDesktopClient` from
`@authward/desktop/react` to get `authClient.useSession()` too.

A sign-in never throws. It returns `{ data, error }`, with these codes besides the server's own:

| Error code             | When                                                             |
| ---------------------- | ---------------------------------------------------------------- |
| `SIGN_IN_CANCELLED`    | The browser didn't come back in time                             |
| `TWO_FACTOR_REQUIRED`  | The account has two-factor sign-in and no `twoFactorPage` is set |
| `NOT_CONFIGURED`       | `receiver` or `openExternal` was not passed                      |
| `BROWSER_FAILED`       | The app could not listen for the sign-in or open the browser     |
| `TOKEN_STORAGE_FAILED` | The token can't be saved                                         |

`twoFactorPage` is an option of the [server plugin](expo.md#server).

When the token store can't save, such as Linux without a keyring, a sign-in answers
`TOKEN_STORAGE_FAILED` with what to install. The store is asked first, so no session is made, and a
session that could not be saved after all is signed out again.

Every other call, such as `signOut` or `getSession`, works as in the [typed client](client.md),
with the token sent as a bearer token. Your own receiver only needs a `start()` that returns
`{ callbackURL, wait(), close() }`.

## Security notes

- The PKCE verifier stays in the app, so a code read by another app on the same machine, or by
  a page that guesses the port, is useless without it.
- Custom schemes can be claimed by other apps on Windows and Linux. PKCE covers this too, but
  prefer the loopback link where you can.
- The one-time code expires after `codeExpiresIn` seconds (60 by default) and works once.
- Never sign users in inside a `BrowserWindow` or Tauri web view: the app could read what they
  type, and providers such as Google block it.

## Related pages

- [React Native and Expo](expo.md): the shared `@authward/expo/server` plugin
- [Sessions, cookies and CSRF](sessions.md#bearer-tokens): bearer token authentication
- [CLI and TV sign-in](device-authorization.md): device code flow for headless CLIs
