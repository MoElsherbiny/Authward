import type { SecondaryStorage } from '@authward/core'

/** Settings for {@link memoryStorage}. */
export interface MemoryStorageOptions {
  /** The clock used for expiry. Tests can replace it. */
  readonly now?: () => number
}

/** In-memory secondary storage, with a way to see every key for tests. */
export interface MemoryStorage extends SecondaryStorage {
  /** Every live key and value. */
  dump(): Record<string, string>
}

/**
 * Secondary storage in memory, with expiry. For tests and local development only:
 * it is lost on restart and is not shared between processes or edge instances.
 */
export function memoryStorage(options: MemoryStorageOptions = {}): MemoryStorage {
  const now = options.now ?? Date.now
  const entries = new Map<string, { value: string; expiresAt: number }>()

  const live = (key: string) => {
    const entry = entries.get(key)
    if (!entry) return undefined
    if (entry.expiresAt <= now()) {
      entries.delete(key)
      return undefined
    }
    return entry
  }

  return {
    get: (key) => live(key)?.value ?? null,
    set(key, value, ttl) {
      const expiresAt = ttl === undefined ? Number.POSITIVE_INFINITY : now() + ttl * 1000
      entries.set(key, { value, expiresAt })
    },
    delete(key) {
      entries.delete(key)
    },
    increment(key, ttl) {
      const entry = live(key)
      const count = (entry ? Number(entry.value) || 0 : 0) + 1
      entries.set(key, { value: String(count), expiresAt: entry?.expiresAt ?? now() + ttl * 1000 })
      return count
    },
    dump() {
      const result: Record<string, string> = {}
      for (const key of [...entries.keys()]) {
        const entry = live(key)
        if (entry) result[key] = entry.value
      }
      return result
    },
  }
}
