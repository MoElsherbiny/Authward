---
name: authward-node
description: "Node.js integration: toNodeHandler for node:http, Express and Connect. Use when serving Authward from node:http, Express or Connect with toNodeHandler."
---

# @authward/node

`@authward/node` serves Authward from a Node.js server built on `node:http`, Express or Connect, and
reads the session in your own routes.

## Install

You need Node.js 22.18 or later. Works with plain `node:http`, Express 4 or 5, or Connect; the
tested versions of every integration are on the [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md).

```bash
pnpm add @authward/node @authward/core
# or
npm install @authward/node @authward/core
```

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

```ts
// server.ts
import { getSession, toNodeHandler } from '@authward/node'
import express from 'express'
import { auth } from './auth'

const app = express()

app.all('/api/auth/*splat', toNodeHandler(auth)) // Express 4: '/api/auth/*'

app.get('/me', async (req, res) => {
  const session = await getSession(auth, req, res)
  if (!session) {
    res.status(401).json({ message: 'Sign in first' })
    return
  }
  res.json(session.user)
})

app.listen(3000)
```

Without Express, pass the handler to `node:http`:

```ts
import { createServer } from 'node:http'
import { toNodeHandler } from '@authward/node'
import { auth } from './auth'

createServer(toNodeHandler(auth)).listen(3000)
```

## What's included

- `toNodeHandler(auth, options)`: mounts Authward on `node:http`, Express, or Connect before or
  after body parsers, on HTTP/1 and HTTP/2, keeping every `Set-Cookie` header.
- `getSession(auth, req, res)`: reads the session, extends it when it is due and sets the new
  cookie.
- `fromNodeHeaders(headers)`: converts Node's `IncomingHttpHeaders` into Web-standard `Headers` for
  `auth.api` calls.
- `toWebRequest(req, options)` and `writeWebResponse(res, response)`: low-level conversion helpers.
- Only trusts `X-Forwarded-Proto` when `{ trustProxy: true }` is explicitly set.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Pass `{ trustProxy: true }` to `toNodeHandler` only behind a reverse proxy you control.
- Configure `advanced.ipAddressHeaders` in `createAuth` when behind a reverse proxy or CDN so rate
  limits apply per visitor.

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

- references/integrations.md
