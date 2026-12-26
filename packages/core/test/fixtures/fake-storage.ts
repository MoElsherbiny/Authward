import type { SecondaryStorage } from '../../src/storage/secondary-storage'

/**
 * A tiny secondary storage for core tests, with expiry driven by a fake clock. With
 * `atomic: false` it has no `increment`, like Workers KV.
 */
export function fakeStorage(
  now: () => number = Date.now,
  { atomic = true }: { atomic?: boolean } = {},
): SecondaryStorage & {
  entries: Map<string, { value: string; expiresAt: number }>
} {
  const entries = new Map<string, { value: string; expiresAt: number }>()
  const increment = (key: string, ttl: number): number => {
    const entry = entries.get(key)
    const old = entry && entry.expiresAt > now() ? entry : undefined
    const count = (old ? Number(old.value) : 0) + 1
    entries.set(key, { value: String(count), expiresAt: old?.expiresAt ?? now() + ttl * 1000 })
    return count
  }
  return {
    ...(atomic ? { increment } : {}),
    entries,
    get(key) {
      const entry = entries.get(key)
      if (!entry || entry.expiresAt <= now()) return null
      return entry.value
    },
    set(key, value, ttl) {
      entries.set(key, { value, expiresAt: ttl ? now() + ttl * 1000 : Number.POSITIVE_INFINITY })
    },
    delete(key) {
      entries.delete(key)
    },
  }
}
