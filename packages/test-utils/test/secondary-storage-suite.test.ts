import type { SecondaryStorage } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { runSecondaryStorageSuite } from '../src'

/** A correct storage over a `Map`, on the clock it is given. */
function mapStorage(now: () => number): Required<SecondaryStorage> {
  const entries = new Map<string, { value: string; expires: number }>()
  const read = (key: string) => {
    const entry = entries.get(key)
    return entry && entry.expires > now() ? entry : undefined
  }
  const end = (ttl = Number.POSITIVE_INFINITY): number => now() + ttl * 1000
  return {
    get: async (key) => read(key)?.value ?? null,
    set: async (key, value, ttl) => void entries.set(key, { value, expires: end(ttl) }),
    delete: async (key) => void entries.delete(key),
    increment: async (key, ttl) => {
      const { value, expires } = read(key) ?? { value: '0', expires: end(ttl) }
      const next = Number(value) + 1
      entries.set(key, { value: String(next), expires })
      return next
    },
  }
}

let clock = 0
const calls = { make: 0, close: 0 }

runSecondaryStorageSuite({
  name: 'own clock',
  make: () => {
    calls.make += 1
    return mapStorage(() => clock)
  },
  advanceTime: (ms) => {
    clock += ms
  },
  close: () => {
    calls.close += 1
  },
})
runSecondaryStorageSuite({ name: 'real clock', make: async () => mapStorage(Date.now) })

// Like Cloudflare KV: no counter, and an expiry too long to wait for, so those cases skip.
runSecondaryStorageSuite({
  name: 'long expiry and no counter',
  minTtl: 60,
  make: () => {
    const { increment: _, ...storage } = mapStorage(Date.now)
    return storage
  },
})

// In a `describe`, so it runs after the suites above.
describe('what the suite did with the storage', () => {
  it('closed one storage for each it made', () => {
    // Assert
    expect(calls.make).toBeGreaterThan(1)
    expect(calls.close).toBe(calls.make)
  })
})
