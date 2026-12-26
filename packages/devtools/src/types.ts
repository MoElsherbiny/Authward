/** One security event, as the panel shows it. Events never hold secrets. */
export interface DevtoolsEvent {
  readonly type: string
  /** When it happened, as an ISO 8601 string. */
  readonly at: string
  readonly ipAddress: string | null
  readonly userAgent: string | null
  readonly detail?: Readonly<Record<string, unknown>> | undefined
}

/** What `GET /devtools/state` returns for the signed-in user. */
export interface DevtoolsState {
  readonly user: {
    readonly id: string
    readonly name: string
    readonly email: string
    readonly emailVerified: boolean
  }
  readonly session: {
    readonly id: string
    readonly createdAt: string
    readonly expiresAt: string
    readonly ipAddress: string | null
    readonly userAgent: string | null
  }
  /** The ids of the plugins in `createAuth`, in order. */
  readonly plugins: readonly string[]
  readonly settings: {
    readonly basePath: string
    readonly baseURL: string | null
    readonly rateLimit: boolean
    readonly cookiePrefix: string
    readonly secureCookies: boolean | null
  }
  /** This user's recent events, newest first. */
  readonly events: readonly DevtoolsEvent[]
}

/** Options for the `devtools()` server plugin. */
export interface DevtoolsOptions {
  /**
   * Serve `GET /devtools/state`. Default: on only when `NODE_ENV` is `development`.
   * When off, the route answers 404 and no events are kept.
   */
  readonly enabled?: boolean
  /** Events kept for each user, newest first. Default 50, at most 500. */
  readonly maxEvents?: number
}
