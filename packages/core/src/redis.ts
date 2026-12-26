/**
 * @authward/core/redis: sessions, rate limits and lockouts in Redis, Valkey or Upstash.
 * @packageDocumentation
 */
import type { SecondaryStorage } from './storage/secondary-storage'

/** Options for {@link redisStorage}. */
export interface RedisStorageOptions {
  /**
   * Sends one command and returns Redis's answer, so any client works:
   * `(args) => client.sendCommand(args)` for node-redis, or
   * `([name, ...args]) => client.call(name, ...args)` for ioredis.
   */
  readonly send: (command: [string, ...string[]]) => Promise<unknown>
  /** Put before every key, for a Redis you share with other apps. */
  readonly prefix?: string
}

/** One step for Redis, so a counter can never be left without an expiry. */
const INCREMENT =
  "local n = redis.call('INCR', KEYS[1]) " +
  "if n == 1 or redis.call('TTL', KEYS[1]) == -1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end " +
  'return n'

function ttlSeconds(ttl: number): string {
  if (typeof ttl !== 'number' || !Number.isFinite(ttl))
    throw new RangeError('redisStorage: ttl must be a finite number.')
  return String(Math.max(1, Math.ceil(ttl)))
}

/**
 * Secondary storage over any Redis client. It counts atomically, so rate limits and lockouts
 * live here too.
 * @example
 * createAuth({ secondaryStorage: redisStorage({ send: (args) => client.sendCommand(args) }) })
 */
export function redisStorage(options: RedisStorageOptions): SecondaryStorage {
  const { send, prefix = '' } = options
  return {
    async get(key) {
      const value = await send(['GET', prefix + key])
      return value === null || value === undefined ? null : String(value)
    },
    async set(key, value, ttl) {
      const expiry = ttl === undefined ? [] : ['EX', ttlSeconds(ttl)]
      await send(['SET', prefix + key, value, ...expiry])
    },
    async delete(key) {
      await send(['DEL', prefix + key])
    },
    async increment(key, ttl) {
      const raw = await send(['EVAL', INCREMENT, '1', prefix + key, ttlSeconds(ttl)])
      if (raw === null || raw === undefined || (typeof raw !== 'number' && typeof raw !== 'string'))
        throw new TypeError('redisStorage: increment did not receive a numeric count.')
      const count = Number(raw)
      if (!Number.isFinite(count))
        throw new TypeError('redisStorage: increment did not receive a numeric count.')
      return count
    },
  }
}
