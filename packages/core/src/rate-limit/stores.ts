import { isAuthwardError } from '../domain/errors'
import type { DataStore } from '../storage/data-store'
import type { SecondaryStorage } from '../storage/secondary-storage'
import type { RateLimitHit, RateLimitRule, RateLimitStore } from './types'

interface Counter {
  count: number
  resetAt: number
}

const MAX_MEMORY_KEYS = 10_000

function next(current: Counter | undefined, rule: RateLimitRule, now: number): Counter {
  if (!current || current.resetAt <= now) return { count: 1, resetAt: now + rule.window * 1000 }
  return { count: current.count + 1, resetAt: current.resetAt }
}

function evictForCap(counters: Map<string, Counter>, maxKeys: number, now: number): void {
  for (const [name, counter] of counters) if (counter.resetAt <= now) counters.delete(name)
  while (counters.size >= maxKeys) {
    const oldest = counters.keys().next().value
    if (oldest === undefined) break
    counters.delete(oldest)
  }
}

/** Counters in this process. Old windows are dropped once the map grows large, with a hard cap. */
export function memoryRateLimitStore(maxKeys: number = MAX_MEMORY_KEYS): RateLimitStore {
  const counters = new Map<string, Counter>()
  return {
    async hit(key, rule, now): Promise<RateLimitHit> {
      if (!counters.has(key) && counters.size >= maxKeys) evictForCap(counters, maxKeys, now)
      const counter = next(counters.get(key), rule, now)
      counters.set(key, counter)
      return counter
    },
  }
}

/**
 * Counters in Redis or any secondary storage that can count atomically. Each window gets its
 * own key, counted with `increment`, so parallel requests on any server never share a count.
 */
export function secondaryRateLimitStore(
  storage: SecondaryStorage & Required<Pick<SecondaryStorage, 'increment'>>,
): RateLimitStore {
  return {
    async hit(key, rule, now): Promise<RateLimitHit> {
      const length = rule.window * 1000
      const start = Math.floor(now / length) * length
      const resetAt = start + length
      const ttl = Math.max(1, Math.ceil((resetAt - now) / 1000))
      const count = await storage.increment(`rate-limit:${key}:${start}`, ttl)
      return { count, resetAt }
    },
  }
}

/**
 * Counters in the `rateLimit` table, shared by every server. A count moves only when the row
 * still holds the values that were read, and a request that loses the race reads again, so a
 * burst of parallel requests can't all pass on one count.
 */
export function databaseRateLimitStore(store: DataStore): RateLimitStore {
  return {
    async hit(key, rule, now): Promise<RateLimitHit> {
      const where = [{ field: 'key', value: key }]
      for (let round = 0; round < 8; round++) {
        const row = await store.findOne<{ count: number; resetAt: number }>('rateLimit', where)
        const counter = next(row ?? undefined, rule, now)
        const values = { count: counter.count, resetAt: counter.resetAt }
        if (row) {
          const same = [
            ...where,
            { field: 'count', value: row.count },
            { field: 'resetAt', value: row.resetAt },
          ]
          if ((await store.updateMany('rateLimit', same, values)) > 0) return counter
        } else if (await createdFirst(store, key, values)) return counter
      }
      // Too much contention to count: treat the request as over the limit.
      return { count: Number.MAX_SAFE_INTEGER, resetAt: now + rule.window * 1000 }
    },
  }
}

async function createdFirst(store: DataStore, key: string, values: Counter): Promise<boolean> {
  try {
    await store.create('rateLimit', { key, ...values })
    return true
  } catch (error) {
    if (isAuthwardError(error) && error.code === 'CONFLICT') return false
    throw error
  }
}
