# Devtools panel

`@authward/devtools` shows what Authward knows about you while you build: your session,
the Authward cookies scripts can read, the plugins in `createAuth` and your latest security
events, such as `sign-in.failed` with its reason.

```bash
pnpm add -D @authward/devtools
```

It has two halves: a server plugin that answers with the data, and a panel for the browser. You need
both.

## Server

Add the plugin. It serves `GET /devtools/state`.

```ts
import { createAuth } from '@authward/core'
import { devtools } from '@authward/devtools'
import { twoFactor } from '@authward/plugins'

export const auth = createAuth({
  // ...
  plugins: [twoFactor(), devtools()],
})
```

| Option      | Default                             | What it does                                      |
| ----------- | ----------------------------------- | ------------------------------------------------- |
| `enabled`   | on when `NODE_ENV` is `development` | Serve the route and keep events. Off answers 404. |
| `maxEvents` | `50`                                | Events kept for each user, from 1 to 500.         |

`devtools` is imported by your auth file, so keep it in `dependencies` if your production install
leaves dev dependencies out.

The route needs a session and returns only the caller's own session and events. It never
returns a session token, password hash or secret, and it sends `Cache-Control: no-store`.
Events are kept in memory, at most for 1,000 users, and are lost when the server restarts.
It has its own rate limit of 60 requests a minute.

Leave `enabled` unset in production. If you turn it on there, any signed-in user can read
their own recent events and the list of your plugins.

## Browser

Mount the panel from a development build only, so it never ships to your users. With Vite, put this
in your app's entry file. With another bundler, use its own check, such as
`process.env.NODE_ENV === 'development'`:

```ts
if (import.meta.env.DEV) {
  const { mountDevtools } = await import('@authward/devtools/panel')
  mountDevtools()
}
```

An **Auth** button appears in the bottom right corner. It opens the panel, and Escape closes
it. **Refresh** loads the state again. Sign in first: signed out, the panel has nothing to show.

| Option     | Default            | What it does                 |
| ---------- | ------------------ | ---------------------------- |
| `baseURL`  | this page's origin | Where the auth server lives  |
| `basePath` | `/api/auth`        | Where the auth routes live   |
| `side`     | `right`            | `left` or `right` corner     |
| `open`     | `false`            | Open the panel straight away |
| `fetch`    | global `fetch`     | A custom fetch               |
| `target`   | `document.body`    | Where to add the panel       |

`mountDevtools` returns `{ open, close, refresh, unmount }`.

The panel lives in a shadow root, so your CSS and its CSS never mix. Every value is shown as
plain text, so a user agent or event detail can't inject markup. The session cookie is
`httpOnly`, so the panel can't read it, and neither can any other script. The Cookies section
lists only the names of Authward cookies that scripts can read, never their values.

## Checking your setup

For production checks, run [`npx @authward/cli doctor`](cli.md#doctor). It looks at your secret,
URLs, cookies, rate limits, plugins, `.env` files, schema and versions, and exits with 1 when
it finds a problem.

## Related pages

- [Logs, traces, metrics and health checks](observability.md): production telemetry and redaction
- [CLI](cli.md#doctor): running `doctor --production` in CI
- [Audit log](audit-log.md): persistent tamper-evident security events
