import type { AdditionalField } from '../domain/customise-schema'
import type { SessionData } from '../session/session-data'
import type { InitialSessionFields } from '../session/session-manager'
import type { SecondaryStorage } from '../storage/secondary-storage'

/** Adds values to the answer of `getSession`. See `session.extend`. */
export type SessionExtender = (
  data: SessionData,
) => Readonly<Record<string, unknown>> | Promise<Readonly<Record<string, unknown>>>

/** How sessions last and refresh. All times are in seconds. */
export interface SessionOptions {
  /**
   * Extra fields stored on every session. Fill them from `defaultValue`, `initialFields`,
   * `auth.api.setSessionFields` or, for fields marked `input: true`, `updateSession`.
   */
  readonly additionalFields?: Readonly<Record<string, AdditionalField>>
  /**
   * Works out extra fields for each new session, such as the user's last workspace. It runs
   * wherever sessions are stored, unlike database hooks. An error stops the sign-in.
   */
  readonly initialFields?: InitialSessionFields
  /**
   * Adds values to what `getSession` answers, such as the user's permissions, next to
   * `session` and `user`. It runs on every `getSession` call, cookie cache included, and its
   * type reaches `auth.api.getSession` and the client's `useSession`.
   */
  readonly extend?: SessionExtender
  /** How long a session lasts without use. Default 7 days. */
  readonly expiresIn?: number
  /**
   * How old a session must be before a request extends it. Default 1 day. Larger
   * values mean fewer database writes. 0 extends it on every request.
   */
  readonly updateAge?: number
  /**
   * How recent a sign-in must be for sensitive changes, such as a new email address,
   * without asking for the password again. Default 10 minutes. 0 always asks.
   */
  readonly freshAge?: number
  /** Turns off sliding refresh, so sessions end `expiresIn` after sign-in. */
  readonly disableSessionRefresh?: boolean
  /**
   * The longest a session can last however often it is used. After it the user signs in
   * again. Default 30 days, or `expiresIn` when that is longer.
   */
  readonly maxLifetime?: number
  /**
   * Keeps a short-lived signed copy of the session in a cookie, so most requests skip
   * the database. Off by default. A revoked session can stay usable for up to `maxAge`.
   */
  readonly cookieCache?: { readonly enabled?: boolean; readonly maxAge?: number }
  /** With `secondaryStorage`, also keep sessions in the database. Default false. */
  readonly storeSessionInDatabase?: boolean
  /**
   * Also accepts the signed session token in `Authorization: Bearer`, and returns it
   * in a `set-auth-token` header, for mobile apps and other clients without cookies.
   * Off by default. Any script that can read the header can use the token.
   */
  readonly bearer?: boolean
}

/** Cookie settings most apps never change. */
export interface CookieOptions {
  /** The start of every cookie name. Default `authward`. */
  readonly cookiePrefix?: string
  /**
   * Forces the `Secure` flag on or off. By default it is on for HTTPS and off for
   * plain HTTP, which only makes sense on localhost.
   */
  readonly useSecureCookies?: boolean
  /**
   * Shares cookies across subdomains. To share them between `app.example.com` and
   * `api.example.com`, set `domain: 'example.com'`. Without `domain`, the host of `baseURL` is
   * used, which covers only that host and names under it.
   */
  readonly crossSubDomainCookies?: { readonly enabled: boolean; readonly domain?: string }
  /** When other sites may send the cookies along. */
  readonly cookies?: CrossSiteCookieOptions
}

/** Cookie settings for apps whose pages and auth server are on different sites. */
export interface CrossSiteCookieOptions {
  /**
   * Default `lax`. `none` lets pages on another site call the auth routes, and needs https:
   * over plain http, cookies stay `lax`. With `strict`, a user who follows a link from another
   * site looks signed out on the first page.
   */
  readonly sameSite?: 'lax' | 'strict' | 'none'
  /**
   * Keeps a separate cookie per top-level site (CHIPS), for an app embedded in other sites.
   * Browsers that block third-party cookies still allow these. Needs https.
   */
  readonly partitioned?: boolean
}

/** Request settings most apps never change. */
export interface RequestOptions {
  /**
   * Headers that hold the client IP, set by a proxy you trust, such as
   * `cf-connecting-ip` on Cloudflare. Default none, so the IP is not recorded.
   * Never list a header your host does not overwrite, as clients can fake it.
   */
  readonly ipAddressHeaders?: readonly string[]
  /**
   * The proxies in front of the app that add to a list header such as `x-forwarded-for`: how
   * many there are, or their addresses and ranges, such as `['10.0.0.0/8']`. The client is the
   * last address none of them added. Default 1.
   */
  readonly trustedProxies?: number | readonly string[]
  /** Turns off the Origin check on state-changing requests. Only for tests. */
  readonly disableCSRFCheck?: boolean
  /**
   * The header that carries a request id from your proxy or load balancer. It is echoed
   * on the response and added to log lines. Default `x-request-id`; `false` always makes a new id.
   */
  readonly requestIdHeader?: string | false
}

/** Session settings after validation. */
export interface ResolvedSessionOptions {
  readonly expiresIn: number
  readonly updateAge: number
  readonly freshAge: number
  readonly maxLifetime: number
  readonly disableRefresh: boolean
  readonly cookieCache: { readonly enabled: boolean; readonly maxAge: number }
  readonly storeInDatabase: boolean
  readonly bearer: boolean
}

/** Cookie settings after validation. */
export interface ResolvedCookieOptions {
  readonly prefix: string
  /** `undefined` means decided per request from the URL. */
  readonly secure: boolean | undefined
  /** The shared parent domain, or `undefined` for host-only cookies. */
  readonly domain: string | undefined
  readonly sameSite: 'Lax' | 'Strict' | 'None'
  readonly partitioned: boolean
}

/** Everything session-related in the resolved options. */
export interface ResolvedSessionSettings {
  readonly session: ResolvedSessionOptions
  readonly cookies: ResolvedCookieOptions
  readonly ipAddressHeaders: readonly string[]
  readonly trustedProxies: number | readonly string[]
  readonly disableCSRFCheck: boolean
  readonly secondaryStorage: SecondaryStorage | undefined
}
