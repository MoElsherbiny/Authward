---
name: authward-devtools
description: "See the current session, cookies, plugins and recent security events in development, in a small browser panel. Use when debugging sign-in in development: the devtools() plugin and the browser panel showing the session, cookies, plugins and recent events."
---

# @authward/devtools

`@authward/devtools` shows developers what Authward sees while they build: a small browser panel
with the current session, cookies, plugins and recent security events.

## Install

You need Node.js 22.18 or later. The code uses only web-standard APIs, so it can also run on Bun,
Deno and Cloudflare Workers: see [what is tested on each
runtime](https://github.com/MoElsherbiny/Authward/blob/main/docs/api/runtimes.md). The panel runs
in any browser. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add -D @authward/devtools
# or
npm install -D @authward/devtools
```

`@authward/core` is a peer dependency and should stay in your regular `dependencies`, not
`devDependencies`.

## Quick start

1. Add the plugin. It answers only when `NODE_ENV` is `development`:

```ts
// auth.ts
import { createAuth } from '@authward/core'
import { devtools } from '@authward/devtools'

export const auth = createAuth({
  // ...
  plugins: [devtools()],
})
```

2. Mount the panel from a development build only, so it never ships to your users. This is how it
   looks with Vite:

```ts
// main.ts
if (import.meta.env.DEV) {
  const { mountDevtools } = await import('@authward/devtools/panel')
  mountDevtools()
}
```

3. Sign in, then press the **Auth** button in the bottom right corner.

## What's included

- `devtools()`: server plugin exposing `/devtools/state` only when `NODE_ENV === 'development'`.
- `mountDevtools()` (`@authward/devtools/panel`): floating browser panel showing the current
  session, readable Authward cookies, active plugins, and recent security events.
- Scoped to the caller's own session and events, never exposing raw tokens, password hashes, or
  secrets.
- Renders inside a Shadow DOM root as plain text so it never leaks styles or executes HTML.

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

- references/devtools.md
