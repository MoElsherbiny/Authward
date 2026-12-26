# Multiple accounts on one browser

The `multiSession` plugin lets one browser stay signed in to several accounts and switch
between them, like a mail app with a work and a personal account.

```ts
import { createAuth } from '@authward/core'
import { multiSession } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [multiSession({ maximumSessions: 5 })],
})
```

```ts
import { createAuthClient } from '@authward/client'
import { multiSessionClient } from '@authward/plugins/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({ plugins: [multiSessionClient()] })
```

It adds no table. Each account's session also lives in a device cookie of its own, signed and
httpOnly, with the session cookie's attributes. The cookie's name comes from a hash of the
session token, so it gives nothing away.

## Switch accounts

To add an account, send the user to your sign-in page while they are signed in. The new session joins
the list and becomes the active one.

```ts
const { data } = await authClient.multiSession.listDeviceSessions()
// data.sessions: [{ session, user }, ...], for an account menu

await authClient.multiSession.setActive({ sessionId })
await authClient.multiSession.revoke({ sessionId }) // sign one account out of this browser
```

| Route                                     | What it does                                                    |
| ----------------------------------------- | --------------------------------------------------------------- |
| `GET /multi-session/list-device-sessions` | The live sessions this browser holds, with their users          |
| `POST /multi-session/set-active`          | Makes one of them the active session: `{ sessionId }`           |
| `POST /multi-session/revoke`              | Ends one of them; if it was active, the next one becomes active |

Server names: `listDeviceSessions`, `setActiveSession` and `revokeDeviceSession`.

## Options

| Option            | Default | What it does                                        |
| ----------------- | ------- | --------------------------------------------------- |
| `maximumSessions` | `5`     | Accounts one browser can hold at once, from 1 to 10 |

## How it stays safe

- The routes act only on sessions whose signed cookies this browser sent. Any other session id,
  even a real one, reads as `SESSION_NOT_FOUND`, so one account can't reach another's sessions.
- A changed or copied cookie fails its signature or its name check and is ignored.
- Cookies of ended sessions are deleted the next time the browser calls.
- `POST /sign-out` ends every session the browser holds, not only the active one.
- Signing in again as the same user on the same browser ends that user's older session there.
- Once the browser holds `maximumSessions` accounts (5 by default, at most 10), a new sign-in
  still works but is not added to the list.
- Switching emits `session.switched`, and revoking emits `session.revoked`.

## Related pages

- [Sessions, cookies and CSRF](sessions.md): session lifetime, cookies and revocation
- [Typed client](client.md#the-session): reactive session updates across tabs
- [One-time tokens](one-time-token.md): handing a session across domains or apps
