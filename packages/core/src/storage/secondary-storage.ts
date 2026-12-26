/**
 * A small key-value store such as Redis, Cloudflare KV or Upstash. Authward uses it
 * for sessions, rate limits and lockouts, which saves the database a query for each. A session
 * check still reads the user from the database, so a ban or a profile change applies at once;
 * only the cookie cache skips that read.
 * Values are strings; Authward stores JSON in them.
 */
export interface SecondaryStorage {
  /** Returns the value, or `null` when the key is missing or expired. */
  get(key: string): Promise<string | null> | string | null
  /** Stores a value. With `ttl`, the key expires after that many seconds. */
  set(key: string, value: string, ttl?: number): Promise<void> | void
  delete(key: string): Promise<void> | void
  /**
   * Adds 1 to a counter in one atomic step and returns the new count. A missing key starts
   * at 0 and expires `ttl` seconds after it is created; adding to it does not move the
   * expiry. With Redis, run `INCR`, then `EXPIRE key ttl NX`, in one `MULTI`.
   *
   * Rate limits and sign-in lockouts are kept in secondary storage only when this method
   * is present, because counts made with `get` and `set` can race: parallel requests all
   * read the same count. Without it they go to the database.
   */
  increment?(key: string, ttl: number): Promise<number> | number
}

/** True when the storage can count in one atomic step, so limits can live in it. */
export function canCount(
  storage: SecondaryStorage | undefined,
): storage is SecondaryStorage & Required<Pick<SecondaryStorage, 'increment'>> {
  return typeof storage?.increment === 'function'
}

/** True when the value has the three secondary storage methods. */
export function isSecondaryStorage(value: unknown): value is SecondaryStorage {
  if (typeof value !== 'object' || value === null) return false
  const store = value as Record<string, unknown>
  return ['get', 'set', 'delete'].every((method) => typeof store[method] === 'function')
}
