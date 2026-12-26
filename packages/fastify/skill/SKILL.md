---
name: authward-fastify
description: "Fastify plugin that serves Authward routes. Use when serving Authward from Fastify with the authwardFastify plugin."
---

# @authward/fastify

`@authward/fastify` is a Fastify plugin that serves Authward's routes from your Fastify server and
reads the session in your own.

## Install

You need Node.js 22.18 or later and Fastify 5. The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/fastify @authward/core
# or
npm install @authward/fastify @authward/core
```

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

```ts
// server.ts
import Fastify from 'fastify'
import { authwardFastify, getSession } from '@authward/fastify'
import { auth } from './auth'

const app = Fastify()
await app.register(authwardFastify, { auth }) // serves /api/auth/*

app.get('/me', async (request, reply) => {
  const session = await getSession(auth, request, reply)
  return session?.user ?? reply.code(401).send({ message: 'Sign in first' })
})

await app.listen({ port: 3000 })
```

## What's included

- `authwardFastify`: Fastify 5 plugin serving every Authward route under `basePath`. It reads JSON,
  form and SCIM bodies itself, without `@fastify/formbody`.
- `getSession(auth, request, reply)`: reads the session, extends it when it is due and sets the new
  cookie.
- `toWebRequest(request)` and `sendWebResponse(reply, response)`: low-level helpers to convert
  between Fastify and Web-standard `Request`/`Response`, preserving multiple `Set-Cookie` headers.

## Production notes

- Set `AUTH_SECRET` (at least 32 random characters) and an `https://` `baseURL` in production.
- Enable Fastify's `trustProxy` option only behind a reverse proxy you control so `request.protocol`
  and `request.ip` reflect the real client.
- Set `advanced.ipAddressHeaders` in `createAuth` when behind a CDN or edge proxy so rate limits
  apply per visitor.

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
