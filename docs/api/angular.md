# Angular

`@authward/angular` adds Authward to an Angular 20 or later app: a provider, the session
as a signal, route guards, and an `HttpClient` interceptor. It works with server rendering.

```sh
pnpm add @authward/angular @authward/client
```

## Setup

```ts
// app.config.ts
import type { ApplicationConfig } from '@angular/core'
import { provideHttpClient, withInterceptors } from '@angular/common/http'
import { provideRouter } from '@angular/router'
import { authInterceptor, provideAuthward } from '@authward/angular'
import { createAuthClient } from '@authward/client'
import type { auth } from '../server/auth' // type-only: your createAuth file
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

| Option              | Default    | What it does                                                  |
| ------------------- | ---------- | ------------------------------------------------------------- |
| `client`            | required   | The client, shared by the whole app                           |
| `createClient`      | none       | Makes a client per page request instead, for server rendering |
| `signInPath`        | `/sign-in` | Where `requireSession` sends people who are signed out        |
| `homePath`          | `/`        | Where `requireGuest` sends people who are signed in           |
| `credentialOrigins` | none       | Other origins that get the user's cookies from `HttpClient`   |

This is the browser side. The auth routes run on your server: see
[Framework integrations](integrations.md). When the server is on another origin, pass its `baseURL` to
`createAuthClient` and follow [Another origin](client.md#another-origin).

Give either `client` or `createClient`. `signInPath` and `homePath` must be paths inside the
app; anything else throws at startup.

## The session

```ts
import { Component } from '@angular/core'
import { RouterLink } from '@angular/router'
import { injectSession } from '@authward/angular'
import type { auth } from '../server/auth'

@Component({
  selector: 'app-header',
  imports: [RouterLink],
  template: `
    @if (session().data; as current) {
      <p>Signed in as {{ current.user.email }}</p>
    } @else if (!session().isPending) {
      <a routerLink="/sign-in">Sign in</a>
    }
  `,
})
export class Header {
  readonly session = injectSession<typeof auth>()
}
```

`injectSession()` returns a read-only signal of `{ data, error, isPending, isRefetching }`. It updates
after sign-in and sign-out in this tab and in other tabs, and stops listening when the
component or service is destroyed. Call the client's methods through `injectAuthClient()`
or your own `authClient`.

## Guards

```ts
import type { Routes } from '@angular/router'
import { requireGuest, requireSession } from '@authward/angular'

export const routes: Routes = [
  { path: 'sign-in', component: SignIn, canActivate: [requireGuest()] },
  { path: 'account', component: Account, canActivate: [requireSession()] },
  { path: 'admin', canMatch: [requireSession()], loadChildren: () => import('./admin') },
]
```

- `requireSession()` waits for the session, then lets the route through or sends the person
  to `signInPath` with `?redirectTo=` set to the page they asked for.
- A session that fails to load, for example when the server is down, counts as signed out.
- `requireGuest()` sends signed-in people to `homePath`, for sign-in and sign-up pages.
- Both take `{ redirectTo }` and work as `canActivate`, `canActivateChild` and `canMatch`.

Guards decide what the page shows. Your server still checks the session on every request
that reads or changes data.

### Going back after sign-in

When you read `redirectTo` on the sign-in page, only follow values that start with a single
`/`, so a crafted link can't send people to another site after they sign in:

```ts
import { Component, inject, signal } from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { authClient } from './app.config'

@Component({
  selector: 'app-sign-in',
  template: `
    <form (submit)="signIn($event, email.value, password.value)">
      <input #email type="email" aria-label="Email" autocomplete="email" />
      <input #password type="password" aria-label="Password" autocomplete="current-password" />
      <button>Sign in</button>
      <p role="alert">{{ message() }}</p>
    </form>
  `,
})
export class SignIn {
  private readonly router = inject(Router)
  private readonly route = inject(ActivatedRoute)
  readonly message = signal('')

  async signIn(event: Event, email: string, password: string) {
    event.preventDefault()
    const { error } = await authClient.signIn.email({ email, password })
    if (error) return this.message.set(error.message)
    const target = this.route.snapshot.queryParamMap.get('redirectTo') ?? '/'
    await this.router.navigateByUrl(/^\/(?![/\\])/.test(target) ? target : '/')
  }
}
```

For ready-made screens, see the [Angular kit](ui.md).

## HTTP interceptor

`authInterceptor` sends the user's cookies with `HttpClient` requests to your own API and to
nothing else.

- Requests to the app's own origin already carry cookies.
- Requests to an origin in `credentialOrigins` get `withCredentials: true`.
- Requests anywhere else are left alone, so cookies never reach a third party.

## Server rendering

With `@angular/ssr`, each page request renders a fresh app. Use `createClient` so the
client sends that request's cookies, and the guards and `injectSession()` see the right
person on the server.

```ts
provideAuthward({
  createClient: ({ cookie }) =>
    createAuthClient<typeof auth>({
      baseURL: 'https://example.com',
      ...(cookie ? { headers: { cookie } } : {}),
    }),
})
```

- `cookie` is the page request's `Cookie` header on the server, and `null` in the browser.
- A client made this way is stopped when the render ends.
- While rendering, `authInterceptor` also copies that `Cookie` header onto requests to the
  app's own origin and to `credentialOrigins`.
- In the browser the session loads again after hydration, so it stays current.

## Related pages

- [Typed client](client.md): `createAuthClient` options, error handling and plugins
- [Prebuilt UI](ui.md#angular): standalone Angular sign-in and account screens
- [Sessions, cookies and CSRF](sessions.md): cross-origin credentials and cookies
