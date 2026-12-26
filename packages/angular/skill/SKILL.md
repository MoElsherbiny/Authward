---
name: authward-angular
description: "Angular binding: a provider, a session signal, route guards and an HTTP interceptor, with server rendering. Use when adding Authward to an Angular app: the provider, the session signal, route guards, the HTTP interceptor or server rendering."
---

# @authward/angular

`@authward/angular` connects an Angular app to your Authward server: the session as a signal, route
guards, and an `HttpClient` interceptor, in the browser and with server rendering.

## Install

You need Angular 20, 21 or 22 (`@angular/core`, `@angular/common`, `@angular/router`), and Node.js
22.18 or later for your tools. Your server needs
[`@authward/core`](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).
The [compatibility
page](https://github.com/MoElsherbiny/Authward/blob/main/docs/reference/compatibility.md) lists
the tested versions.

```bash
pnpm add @authward/angular @authward/client
# or
npm install @authward/angular @authward/client
```

## Quick start

`./auth` is the file that exports `auth`, your Authward instance. If you don't have one yet, start
with the [`@authward/core` quick
start](https://github.com/MoElsherbiny/Authward/blob/main/packages/core/README.md#quick-start).

1. Make the client and register it:

```ts
// app.config.ts
import { provideHttpClient, withInterceptors } from '@angular/common/http'
import type { ApplicationConfig } from '@angular/core'
import { provideRouter } from '@angular/router'
import { authInterceptor, provideAuthward } from '@authward/angular'
import { createAuthClient } from '@authward/client'
import type { auth } from './auth' // type-only: no server code reaches the browser
import { routes } from './app.routes'

export const authClient = createAuthClient<typeof auth>()

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideAuthward({ client: authClient }),
  ],
}
```

2. Read the session as a signal:

```ts
// account.ts
import { Component } from '@angular/core'
import { injectSession } from '@authward/angular'
import type { auth } from './auth'

@Component({ selector: 'app-account', template: '{{ session().data?.user?.email }}' })
export class Account {
  readonly session = injectSession<typeof auth>()
}
```

3. Guard the route:

```ts
// app.routes.ts
import type { Routes } from '@angular/router'
import { requireSession } from '@authward/angular'
import { Account } from './account'

export const routes: Routes = [
  { path: 'account', component: Account, canActivate: [requireSession()] },
]
```

A guard decides what the browser shows. Your API still has to check the session itself.

## What's included

- `provideAuthward({ client })`: registers the Authward client and configuration (`AUTH_CLIENT`,
  `AUTHWARD_CONFIG`).
- `injectSession()` and `injectAuthClient()`: read the reactive session signal and typed client in
  any injection context.
- `requireSession()` and `requireGuest()`: functional route guards (`canActivate`,
  `canActivateChild`, `canMatch`) with safe `redirectTo` handling.
- `authInterceptor`: sends cookies to trusted `credentialOrigins` in the browser and forwards the
  incoming `Cookie` header during SSR.
- `sessionReady()`: resolves once the initial session state settles.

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

- references/angular.md
- references/client.md
