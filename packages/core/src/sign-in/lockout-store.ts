import { databaseRateLimitStore } from '../rate-limit/stores'
import type { RateLimitStorage } from '../rate-limit/types'
import type { DataStore } from '../storage/data-store'
import { canCount, type SecondaryStorage } from '../storage/secondary-storage'

/** Failed sign-ins for one account, and when the count ends. */
export interface LockState {
  readonly count: number
  /** Milliseconds since the epoch. */
  readonly resetAt: number
}

/**
 * Where failed sign-in counts are kept. Each store counts a try in one atomic step, so
 * parallel guesses can't all read the same count and pass together.
 */
export interface LockoutStore {
  /** Counts one try and returns the count after it. A count starts when `window` begins. */
  claim(key: string, now: number, window: number): Promise<LockState>
  /** Keeps the count locked until `until`, in milliseconds since the epoch. */
  lock(key: string, until: number, now: number): Promise<void>
  /** Ends the count and any lock, after a successful sign-in. */
  clear(key: string, now: number, window: number): Promise<void>
}

const MAX_MEMORY_KEYS = 10_000

/**
 * Makes room when the map is full: ended counts first, then the oldest count that is not
 * locked, so a flood of made-up addresses can't clear a lock. A locked one goes only when
 * every entry is locked.
 */
function makeRoom(
  states: Map<string, LockState>,
  locked: Set<string>,
  now: number,
  maxKeys: number,
): void {
  const drop = (key: string) => {
    states.delete(key)
    locked.delete(key)
  }
  for (const [key, state] of states) {
    if (state.resetAt <= now) drop(key)
    // Counts start in order, so the rest of the unlocked ones are still running.
    else if (!locked.has(key)) break
  }
  while (states.size >= maxKeys) {
    const victim = oldestUnlocked(states, locked) ?? states.keys().next().value
    if (victim === undefined) return
    drop(victim)
  }
}

function oldestUnlocked(states: Map<string, LockState>, locked: Set<string>): string | undefined {
  if (locked.size >= states.size) return undefined
  for (const key of states.keys()) if (!locked.has(key)) return key
  return undefined
}

/** Counts in this process, for one server. It never holds more than `maxKeys` counts. */
export function memoryLockoutStore(maxKeys: number = MAX_MEMORY_KEYS): LockoutStore {
  const states = new Map<string, LockState>()
  const locked = new Set<string>()
  return {
    async claim(key, now, window) {
      if (!states.has(key) && states.size >= maxKeys) makeRoom(states, locked, now, maxKeys)
      const old = states.get(key)
      const state =
        old && old.resetAt > now
          ? { count: old.count + 1, resetAt: old.resetAt }
          : { count: 1, resetAt: now + window * 1000 }
      if (state.count === 1) {
        // A new count goes to the end, which keeps the map in the order counts started.
        states.delete(key)
        locked.delete(key)
      }
      states.set(key, state)
      return state
    },
    async lock(key, until) {
      const old = states.get(key)
      if (!old) return
      states.set(key, { count: old.count, resetAt: Math.max(old.resetAt, until) })
      locked.add(key)
    },
    async clear(key) {
      states.delete(key)
      locked.delete(key)
    },
  }
}

/**
 * Counts in Redis or any secondary storage that can count atomically. Each window has its
 * own counter, and a lock is a separate key that expires on its own.
 */
export function secondaryLockoutStore(
  storage: SecondaryStorage & Required<Pick<SecondaryStorage, 'increment'>>,
): LockoutStore {
  const bucket = (now: number, window: number) => Math.floor(now / (window * 1000))
  return {
    async claim(key, now, window) {
      const until = Number(await storage.get(`${key}:lock`))
      if (until > now) return { count: Number.MAX_SAFE_INTEGER, resetAt: until }
      const start = bucket(now, window) * window * 1000
      const resetAt = start + window * 1000
      const ttl = Math.max(1, Math.ceil((resetAt - now) / 1000))
      return { count: await storage.increment(`${key}:${start}`, ttl), resetAt }
    },
    async lock(key, until, now) {
      const ttl = Math.max(1, Math.ceil((until - now) / 1000))
      await storage.set(`${key}:lock`, String(until), ttl)
    },
    async clear(key, now, window) {
      await storage.delete(`${key}:lock`)
      await storage.delete(`${key}:${bucket(now, window) * window * 1000}`)
    },
  }
}

/** Counts in the `rateLimit` table, shared by every server, moved by compare-and-set. */
export function databaseLockoutStore(store: DataStore): LockoutStore {
  const counter = databaseRateLimitStore(store)
  const where = (key: string) => [{ field: 'key', value: key }]
  return {
    claim: (key, now, window) => counter.hit(key, { window, max: 1 }, now),
    async lock(key, until) {
      await store.updateMany('rateLimit', where(key), { resetAt: until })
    },
    async clear(key) {
      await store.delete('rateLimit', where(key))
    },
  }
}

/** Picks the store that matches the rate-limit storage. */
export function lockoutStoreFor(
  storage: RateLimitStorage,
  store: DataStore,
  secondary: SecondaryStorage | undefined,
): LockoutStore {
  if (storage === 'database') return databaseLockoutStore(store)
  if (storage === 'secondary-storage' && canCount(secondary))
    return secondaryLockoutStore(secondary)
  return memoryLockoutStore()
}
