/** Options for {@link createDashboard}. */
export interface DashboardOptions {
  /** Where the dashboard is mounted. Default `/auth-admin`. */
  readonly basePath?: string | undefined
  /** The name in the top bar. Default the auth `appName`, or `Authward`. */
  readonly title?: string | undefined
  /**
   * Seconds since the admin last confirmed a second factor in this session. Pages ask
   * again after that. Default 900 (15 minutes). `false` turns the check off, which is only
   * meant for local development.
   */
  readonly stepUpWithin?: number | false | undefined
  /** Where "Sign in" sends a visitor without a session. Default `/`. */
  readonly signInURL?: string | undefined
  /** Where the browser goes after signing out. Default `/`. */
  readonly afterSignOutURL?: string | undefined
  /** Maximum form body size in bytes. Default `1_048_576` (1 MiB). */
  readonly maxBodySize?: number | undefined
}

/** Options after defaults and checks. */
export interface ResolvedDashboard {
  readonly basePath: string
  readonly title: string | undefined
  readonly stepUpWithin: number | false
  readonly signInURL: string
  readonly afterSignOutURL: string
  readonly maxBodySize: number
}

/** What {@link createDashboard} returns. */
export interface Dashboard {
  /** The Web-standard handler. Send every request under `basePath` to it. */
  readonly handler: (request: Request) => Promise<Response>
  /** Where it is mounted, for routing in your framework. */
  readonly basePath: string
}
