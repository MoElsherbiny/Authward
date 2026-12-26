import {
  DestroyRef,
  type EnvironmentProviders,
  InjectionToken,
  inject,
  makeEnvironmentProviders,
  REQUEST,
} from '@angular/core'
import type { AuthClientBase } from '@authward/client'

/** What a client factory gets. `cookie` is the incoming request's header on the server. */
export interface ServerRequestInfo {
  /** The `Cookie` header of the page request being rendered, or `null` in the browser. */
  readonly cookie: string | null
}

/** Where the client comes from: one shared client, or one made per app instance. */
export type ClientSource<C extends AuthClientBase<unknown>> =
  | {
      /** The client from `createAuthClient`, shared by the whole app. */
      readonly client: C
      readonly createClient?: never
    }
  | {
      readonly client?: never
      /**
       * Makes the client. Use it for server rendering: it runs once per page request, gets
       * that request's cookies, and the client is stopped when the render ends.
       */
      readonly createClient: (request: ServerRequestInfo) => C
    }

/** Settings for {@link provideAuthward}. */
export type AuthwardConfig<C extends AuthClientBase<unknown>> = ClientSource<C> & AuthwardOptions

/** The settings besides the client. */
export interface AuthwardOptions {
  /** Where `requireSession` sends people who are signed out. Default `/sign-in`. */
  readonly signInPath?: string
  /** Where `requireGuest` sends people who are signed in. Default `/`. */
  readonly homePath?: string
  /**
   * Other origins that should get the user's cookies from `HttpClient`, such as an API on
   * another subdomain. Same-origin requests always do. Nothing else ever does.
   */
  readonly credentialOrigins?: readonly string[]
}

/** The resolved settings the guards and interceptor read. */
export interface ResolvedAuthwardConfig {
  readonly signInPath: string
  readonly homePath: string
  readonly credentialOrigins: ReadonlySet<string>
  /** True when the client serves one page request, so it may load the session on the server. */
  readonly perRequest: boolean
}

/** The client instance. Prefer {@link injectAuthClient}. */
export const AUTH_CLIENT: InjectionToken<AuthClientBase<unknown>> = new InjectionToken<
  AuthClientBase<unknown>
>('AUTH_CLIENT')

/** The resolved settings. */
export const AUTHWARD_CONFIG: InjectionToken<ResolvedAuthwardConfig> =
  new InjectionToken<ResolvedAuthwardConfig>('AUTHWARD_CONFIG')

function toOrigin(value: string): string {
  const url = new URL(value)
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`Authward: credentialOrigins takes http(s) origins, got ${value}`)
  }
  return url.origin
}

function internalPath(value: string, name: string): string {
  if (!value.startsWith('/') || value.startsWith('//')) {
    throw new Error(`Authward: ${name} must be a path inside the app, like /sign-in`)
  }
  return value
}

/**
 * Adds Authward to an Angular app.
 * @example
 * bootstrapApplication(App, {
 *   providers: [
 *     provideRouter(routes),
 *     provideHttpClient(withInterceptors([authInterceptor])),
 *     provideAuthward({ client: authClient }),
 *   ],
 * })
 */
export function provideAuthward<C extends AuthClientBase<unknown>>(
  config: AuthwardConfig<C>,
): EnvironmentProviders {
  const resolved: ResolvedAuthwardConfig = {
    signInPath: internalPath(config.signInPath ?? '/sign-in', 'signInPath'),
    homePath: internalPath(config.homePath ?? '/', 'homePath'),
    credentialOrigins: new Set((config.credentialOrigins ?? []).map(toOrigin)),
    perRequest: config.createClient !== undefined,
  }
  return makeEnvironmentProviders([
    { provide: AUTHWARD_CONFIG, useValue: resolved },
    {
      provide: AUTH_CLIENT,
      useFactory: (): AuthClientBase<unknown> => {
        if (config.createClient === undefined) return config.client
        const request = inject(REQUEST, { optional: true })
        const client = config.createClient({ cookie: request?.headers.get('cookie') ?? null })
        // A client made here belongs to this app instance, so stop it with the app.
        inject(DestroyRef).onDestroy(() => client.$session.dispose())
        return client
      },
    },
  ])
}

/** Reads the client inside an injection context. Pass your client's type. */
export function injectAuthClient<C extends AuthClientBase<unknown> = AuthClientBase<unknown>>(): C {
  return inject(AUTH_CLIENT) as C
}
