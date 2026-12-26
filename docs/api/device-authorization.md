# Device sign-in

The `deviceAuthorization` plugin is the OAuth 2.0 device authorization grant
([RFC 8628](https://www.rfc-editor.org/rfc/rfc8628)). It is for apps with no good keyboard or
browser, such as a CLI, a TV app or a smart device. The device shows a short code, the user types
it on your approval page while signed in, and the device gets a session token.

```ts
import { createAuth } from '@authward/core'
import { deviceAuthorization } from '@authward/plugins'

export const auth = createAuth({
  // ...
  session: { bearer: true }, // required: the device sends its token as a header
  plugins: [
    deviceAuthorization({
      clients: { 'acme-cli': { name: 'Acme CLI' } },
      verificationURI: '/device',
    }),
  ],
})
```

```ts
// For your approval page.
import { createAuthClient } from '@authward/client'
import { deviceAuthorizationClient } from '@authward/plugins/client'
import type { auth } from './auth'

export const authClient = createAuthClient<typeof auth>({
  plugins: [deviceAuthorizationClient()],
})
```

Then update your database with `npx @authward/cli generate` (Drizzle, Prisma or SQL) or
`npx @authward/cli migrate` (Kysely). It adds a `deviceCode` table.

## The flow

1. The device posts a form to `POST /device/code` with `client_id=acme-cli`. It gets a
   `device_code`, a `user_code` such as `WDJB-MJHT`, `verification_uri`,
   `verification_uri_complete`, `expires_in` and `interval`.
2. The device shows the code and the link, then polls `POST /device/token` every `interval`
   seconds with `grant_type=urn:ietf:params:oauth:grant-type:device_code`, `device_code` and
   `client_id`.
3. On your approval page, the signed-in user types the code and decides. See
   [Your approval page](#your-approval-page).
4. The next poll returns `{ access_token, token_type: 'Bearer', expires_in }`. The device sends
   it as `Authorization: Bearer`.

| Route                  | Who calls it           | What it does                                               |
| ---------------------- | ---------------------- | ---------------------------------------------------------- |
| `POST /device/code`    | The device (form body) | Starts a sign-in for a listed client                       |
| `POST /device/token`   | The device (form body) | Polls: pending, slow down, denied, expired or the token    |
| `GET /device`          | Your page, signed in   | The client id and name for a code, before the user decides |
| `POST /device/approve` | Your page, signed in   | Approves the sign-in for the signed-in user                |
| `POST /device/deny`    | Your page, signed in   | Turns the sign-in down                                     |

## On the device

A CLI needs nothing but `fetch`:

```ts
const server = 'https://your-app.com/api/auth'
const post = async (path: string, fields: Record<string, string>) => {
  const response = await fetch(server + path, { method: 'POST', body: new URLSearchParams(fields) })
  return response.json()
}

const start = await post('/device/code', { client_id: 'acme-cli' })
console.log(`Open ${start.verification_uri} and enter ${start.user_code}`)

let interval: number = start.interval
let token: string | undefined
while (!token) {
  await new Promise((resolve) => setTimeout(resolve, interval * 1000))
  const answer = await post('/device/token', {
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    device_code: start.device_code,
    client_id: 'acme-cli',
  })
  if (answer.error === 'slow_down') interval = answer.interval
  else if (answer.error && answer.error !== 'authorization_pending') throw new Error(answer.error)
  token = answer.access_token
}
// Keep the token somewhere safe, and send it as `Authorization: Bearer <token>`.
```

## Your approval page

The [prebuilt UI](ui.md#hosted-pages) has this page: `DeviceApproval`, or the hosted page `device`.
To build your own:

It is opened at `verificationURI`, or with `?user_code=WDJB-MJHT` when the user followed
`verification_uri_complete`. A code from the link must still be compared with the one on the
device, so ask the user to confirm it instead of approving at once. All calls need the user's
session cookie.

`GET /device?user_code=WDJB-MJHT` tells what the code is for. Upper and lower case, spaces and
dashes don't matter.

```json
{
  "clientId": "acme-cli",
  "clientName": "Acme CLI",
  "requestedAt": "2026-12-24T10:00:00.000Z",
  "ipAddress": "203.0.113.7",
  "userAgent": "acme-cli/2.1",
  "expiresAt": "2026-12-24T10:10:00.000Z"
}
```

`ipAddress` and `userAgent` are `null` when they are not known. The user agent is whatever the
program calls itself, so show it as text and don't trust it.

`POST /device/approve` and `POST /device/deny` take a JSON body and answer
`{ "status": true }`:

```json
{ "userCode": "WDJB-MJHT" }
```

With the client:

```ts
const { data } = await authClient.device({ query: { user_code: userCode } })
// Show data.clientName, data.requestedAt and data.ipAddress, then on a click:
await authClient.device.approve({ userCode }) // or authClient.device.deny({ userCode })
```

| Error               | Status | When                                                                                         |
| ------------------- | ------ | -------------------------------------------------------------------------------------------- |
| `UNAUTHORIZED`      | 401    | Nobody is signed in                                                                          |
| `INVALID_TOKEN`     | 400    | The code is wrong, expired or already decided                                                |
| `STEP_UP_REQUIRED`  | 403    | Approving only: the user has two-factor on and must confirm with a code first                |
| `SESSION_NOT_FRESH` | 403    | Approving only: the last sign-in is older than `session.freshAge`. Ask them to sign in again |
| `FORBIDDEN`         | 403    | An admin is acting as the user                                                               |

Poll answers use the RFC 8628 error codes: `authorization_pending`, `slow_down` (with a longer
`interval`), `access_denied`, `expired_token` and `invalid_grant`.

## Options

| Option                | Default  | What it does                                                  |
| --------------------- | -------- | ------------------------------------------------------------- |
| `clients`             | required | The apps that may start a sign-in, by client id, with a name  |
| `verificationURI`     | required | Your approval page: a path such as `/device`, or an https URL |
| `expiresIn`           | `600`    | Seconds a code works, from 60 to 1800                         |
| `interval`            | `5`      | Seconds between polls, from 1 to 60                           |
| `requireRecentSignIn` | `true`   | Approving needs a recent sign-in or second factor             |

## How it stays safe

- Only listed clients can start a sign-in. Any other client id gets `invalid_client`.
- The access token is a normal session, so list only your own apps. For third-party apps
  with narrow scopes, use the OpenID Connect provider instead.
- The device code is 256 random bits. The user code is 8 letters from 20 that can't be mixed up,
  about 2.5 × 10^10 codes. Both are stored only as hashes, the short one keyed with your secret, so
  a database copy can't be used to finish a sign-in.
- A code works once and expires in `expiresIn` seconds. Two decisions, or two polls, that race
  can't both win.
- A code issued to one client can't be redeemed by another, and gives the same `invalid_grant`
  as an unknown code.
- A device that polls too fast gets `slow_down` and must wait 5 seconds longer from then on, up to 60.
- Approving needs a signed-in user, and is refused while an admin is acting as someone else.
  A user banned after approving gets no token, and neither does an approval whose session was
  ended before the device collected its own.
- The device gets a new session that lives on after the one that approved it. So approving needs a
  second factor in the last ten minutes, or a recent sign-in for users without one. Turn this off
  with `requireRecentSignIn: false` only if something else protects the page.
- Every route has its own rate limit. Answers are `no-store`. Each step emits an event:
  `device.code-issued`, `device.approved`, `device.denied` and `device.token-issued`.
- Someone may send a user a real code of their own. The app's name is then right, so also show when
  and where the request was made, and ask whether the user started it just now on the device in
  front of them. No server can tell the two cases apart.
- `/device/code` and `/device/token` can be called from a browser app on any site. They ignore
  cookies and set none.

## Related pages

- [Prebuilt UI](ui.md#sign-in-screens): ready-made `DeviceApproval` screen
- [Desktop apps](desktop.md): browser-redirect sign-in for Electron and Tauri apps
- [Sessions, cookies and CSRF](sessions.md#bearer-tokens): bearer sessions used by CLIs
