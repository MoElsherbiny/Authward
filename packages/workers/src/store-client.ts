import type { RateLimitHit, RateLimitStore, SecondaryStorage } from '@authward/core'
import type { DurableObjectNamespaceLike } from './bindings'
import type { StoreRequest } from './store-protocol'

/** Settings for {@link durableObjectStorage} and {@link durableObjectRateLimit}. */
export interface DurableObjectStoreOptions {
  /**
   * How many objects to spread keys over, so one busy object doesn't slow every request.
   * A key always goes to the same object. Choose it once: changing it moves keys, which
   * signs out sessions kept only in secondary storage. Default 8.
   */
  readonly shards?: number
  /**
   * The name the objects are created under. Default `authward` for storage and
   * `authward-limits` for rate limits, so busy counters never slow a session read.
   */
  readonly name?: string
}

/** FNV-1a, enough to spread keys evenly. It is not used for security. */
function shardOf(key: string, shards: number): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < key.length; i += 1) hash = Math.imul(hash ^ key.charCodeAt(i), 0x01000193)
  return (hash >>> 0) % shards
}

/** A broken connection to the object that may work on a new one, as Cloudflare marks it. */
function mayRetry(error: unknown): boolean {
  const mark = error as { retryable?: unknown; overloaded?: unknown } | null
  return mark?.retryable === true && mark.overloaded !== true
}

function caller(
  namespace: DurableObjectNamespaceLike,
  options: DurableObjectStoreOptions,
  defaultName: string,
) {
  const shards = options.shards ?? 8
  if (!Number.isInteger(shards) || shards < 1)
    throw new TypeError('shards must be a whole number above 0.')
  const name = options.name ?? defaultName
  return async <T>(call: StoreRequest): Promise<T> => {
    const id = namespace.idFromName(`${name}:${shardOf(call.key, shards)}`)
    // A stub belongs to the request that made it, and stays broken after some errors, so each
    // call makes its own. It costs nothing: no connection is opened until it is used.
    const send = () =>
      namespace.get(id as never).fetch('https://authward-store/', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(call),
      })
    const response = await send().catch((error: unknown) => {
      if (mayRetry(error)) return send()
      throw error
    })
    if (!response.ok) throw new Error(`The Authward store answered ${response.status}.`)
    return (await response.json()) as T
  }
}

/**
 * Secondary storage in {@link AuthwardStore} Durable Objects. Unlike KV, a change is seen
 * at once everywhere, so a revoked session stops working straight away.
 * @example
 * const auth = createAuth({ database, secondaryStorage: durableObjectStorage(env.AUTH_STORE) })
 */
export function durableObjectStorage(
  namespace: DurableObjectNamespaceLike,
  options: DurableObjectStoreOptions = {},
): SecondaryStorage {
  const call = caller(namespace, options, 'authward')
  return {
    get: async (key) => (await call<{ value: string | null }>({ op: 'get', key })).value,
    async set(key, value, ttl) {
      await call({ op: 'set', key, value, ...(ttl === undefined ? {} : { ttl }) })
    },
    async delete(key) {
      await call({ op: 'delete', key })
    },
    increment: async (key, ttl) =>
      (await call<{ count: number }>({ op: 'increment', key, ttl })).count,
  }
}

/**
 * Rate-limit counters in {@link AuthwardStore} Durable Objects. Each count is one atomic
 * step, so limits hold across every Worker location.
 * @example
 * const auth = createAuth({
 *   database,
 *   secondaryStorage: durableObjectStorage(env.AUTH_STORE), // account lockout counts here too
 *   rateLimit: { store: durableObjectRateLimit(env.AUTH_STORE) },
 * })
 */
export function durableObjectRateLimit(
  namespace: DurableObjectNamespaceLike,
  options: DurableObjectStoreOptions = {},
): RateLimitStore {
  const call = caller(namespace, options, 'authward-limits')
  return { hit: (key, rule, now) => call<RateLimitHit>({ op: 'hit', key, rule, now }) }
}
