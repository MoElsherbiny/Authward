/** How many requests one client may make in a time window. */
export interface RateLimitRule {
  /** The window length in seconds. */
  readonly window: number
  /** The most requests allowed in one window. */
  readonly max: number
}

/** Where rate-limit counters are kept. */
export type RateLimitStorage = 'memory' | 'database' | 'secondary-storage'

/** The `rateLimit` option. */
export interface RateLimitOptions {
  /** On by default. Turn it off only when something in front of Authward limits requests. */
  readonly enabled?: boolean
  /** The default window in seconds. Default 60. */
  readonly window?: number
  /** The default limit per window. Default 100. */
  readonly max?: number
  /**
   * Where counters live, account lockout included. Default `secondary-storage` when
   * `secondaryStorage` can count, `database` when it can't or when `store` is set, and
   * `memory` otherwise. Memory counters are per server, so use another store on serverless.
   */
  readonly storage?: RateLimitStorage
  /**
   * A counter store of your own, such as `durableObjectRateLimit` from `@authward/workers`.
   * It counts requests; account lockout still uses `storage`. `hit` must count atomically, or two requests at once
   * can both pass.
   */
  readonly store?: RateLimitStore
  /**
   * Rules per path, such as `{ '/sign-in/email': { window: 60, max: 5 } }`. A path ending
   * in `/*` covers every path under it. `false` turns limits off for that path.
   */
  readonly customRules?: Readonly<Record<string, RateLimitRule | false>>
  /**
   * What happens when the client IP is unknown. `shared`, the default, counts every such
   * request to a path with its own rule, such as sign-in, in one bucket with 20 times the
   * limit. `skip` does not count them, for a server that something else already protects.
   */
  readonly withoutIp?: 'shared' | 'skip'
}

/** One rule with the paths it covers. */
export interface PathRule {
  readonly path: string
  readonly rule: RateLimitRule | false
}

/** The rate-limit settings after validation. */
export interface ResolvedRateLimit {
  readonly enabled: boolean
  readonly storage: RateLimitStorage
  /** The custom counter store, when one was given. */
  readonly store: RateLimitStore | undefined
  readonly defaultRule: RateLimitRule
  /** Rules checked in order. The first match wins. */
  readonly rules: readonly PathRule[]
  readonly withoutIp: 'shared' | 'skip'
}

/** A counter store. `hit` adds one request and says how many are in the window. */
export interface RateLimitStore {
  hit(key: string, rule: RateLimitRule, now: number): Promise<RateLimitHit>
}

/** The state of one counter after a request. */
export interface RateLimitHit {
  readonly count: number
  /** When the window ends, in milliseconds since the epoch. */
  readonly resetAt: number
}
