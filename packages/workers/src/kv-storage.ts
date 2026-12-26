import type { SecondaryStorage } from '@authward/core'
import type { KVNamespaceLike } from './bindings'

/** Workers KV refuses an expiry shorter than this, in seconds. */
export const KV_MIN_TTL = 60

/** Settings for {@link kvStorage}. */
export interface KvStorageOptions {
  /** Put in front of every key, so one namespace can serve several apps. Default `authward:`. */
  readonly prefix?: string
}

/**
 * Secondary storage in a Workers KV namespace, for sessions, which saves a database
 * query for each session check; the user is still read from the database. KV can take up to 60 seconds to show a change in other locations, so a
 * revoked session can still work there for that long, and expiries under 60 seconds
 * are raised to 60. KV can't count in one atomic step, so rate-limit and lockout counts
 * go to the database instead, or to a Durable Object with {@link durableObjectRateLimit}.
 * @example
 * const auth = createAuth({ database, secondaryStorage: kvStorage(env.SESSIONS) })
 */
export function kvStorage(
  namespace: KVNamespaceLike,
  options: KvStorageOptions = {},
): SecondaryStorage {
  const prefix = options.prefix ?? 'authward:'
  return {
    get: (key) => namespace.get(prefix + key),
    async set(key, value, ttl) {
      const expiry =
        ttl === undefined ? undefined : { expirationTtl: Math.max(KV_MIN_TTL, Math.ceil(ttl)) }
      await namespace.put(prefix + key, value, expiry)
    },
    delete: (key) => namespace.delete(prefix + key),
  }
}
