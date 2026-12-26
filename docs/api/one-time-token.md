# One-time tokens

The `oneTimeToken` plugin hands a signed-in session on to another app or device, such as from
a desktop app to its web page, without sending the session itself.

```ts
import { createAuth } from '@authward/core'
import { oneTimeToken } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [oneTimeToken({ expiresIn: 180 })],
})
```

```ts
import { createAuthClient } from '@authward/client'
import { oneTimeTokenClient } from '@authward/plugins/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({ plugins: [oneTimeTokenClient()] })
```

It adds no table.

## Hand a session on

```ts
// In the signed-in app. Send data.token to the other app.
const { data } = await authClient.oneTimeToken.generate()
```

```ts
// In the other app, once. token is what the first app sent.
const { data, error } = await authClient.oneTimeToken.verify({ token })
```

If the token has to travel in a link, put it after `#`. That part of a URL is not sent to servers, so
it stays out of their logs.

| Route                           | What it does                                                    |
| ------------------------------- | --------------------------------------------------------------- |
| `POST /one-time-token/generate` | Answers `{ token, expiresAt }` for the current session          |
| `POST /one-time-token/verify`   | Trades the token for a new session of its own and sets a cookie |

Server names: `generateOneTimeToken` and `verifyOneTimeToken`.

## Options

| Option       | Default | What it does                                                           |
| ------------ | ------- | ---------------------------------------------------------------------- |
| `expiresIn`  | `180`   | Seconds a token works, from 30 to 900                                  |
| `serverOnly` | `false` | Only your server can make tokens, with `auth.api.generateOneTimeToken` |

## How it stays safe

- A token is 256 random bits. Only its SHA-256 hash is stored.
- It works once, within `expiresIn` seconds (180 by default, from 30 to 900). Two requests that
  race for the same token can't both win.
- The new session is a session of its own, so ending one doesn't end the other.
- It is refused when the session it came from has ended, when the user is banned, and while an
  admin is acting as the user.
- A wrong, used or expired token, and one whose session or user is gone, all give `INVALID_TOKEN`.
- Both routes allow 10 requests a minute for each IP address, and a used token emits
  `one-time-token.used`.

## Related pages

- [Sessions, cookies and CSRF](sessions.md): session tokens and cross-site cookies
- [Multiple accounts in one browser](multi-session.md): switching accounts on one device
- [Deployment and reverse proxies](../guides/deployment-and-proxies.md): cross-domain setups
