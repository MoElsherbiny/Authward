import type { SecondaryStorage } from '@authward/core'
import { afterEach, describe, expect, it } from 'vitest'

/** Settings for {@link runSecondaryStorageSuite}. */
export interface SecondaryStorageSuiteOptions {
  /** Shown in the test names, for example `memoryStorage` or `kvStorage`. */
  readonly name: string
  /** Makes a fresh storage instance for each test. */
  readonly make: () => SecondaryStorage | Promise<SecondaryStorage>
  /**
   * Advances the storage's clock by `ms` milliseconds, so expiry tests run without
   * waiting in real time. Omit for backends that use wall-clock time with small TTLs.
   */
  readonly advanceTime?: (ms: number) => void | Promise<void>
  /** Minimum TTL in seconds enforced by the backend (for example `60` for KV). Default `1`. */
  readonly minTtl?: number
  /** Closes connections after each test. */
  readonly close?: () => void | Promise<void>
}

/**
 * Runs the shared secondary-storage conformance tests: get, set, overwrite, delete,
 * TTL expiry, special/Unicode payloads and optional atomic `increment`.
 * @example
 * runSecondaryStorageSuite({ name: 'memoryStorage', make: () => memoryStorage() })
 */
export function runSecondaryStorageSuite(options: SecondaryStorageSuiteOptions): void {
  const minTtl = options.minTtl ?? 1

  describe(`secondary storage suite: ${options.name}`, () => {
    afterEach(async () => {
      await options.close?.()
    })

    it('stores, reads, overwrites and returns null for missing keys', async () => {
      const storage = await options.make()

      expect(await storage.get('missing')).toBeNull()

      await storage.set('session:1', 'first')
      expect(await storage.get('session:1')).toBe('first')

      await storage.set('session:1', 'second')
      expect(await storage.get('session:1')).toBe('second')
    })

    it('deletes existing keys and ignores deleting missing keys', async () => {
      const storage = await options.make()
      await storage.set('keep', 'yes')
      await storage.set('drop', 'no')

      await storage.delete('drop')
      await storage.delete('never-existed')

      expect(await storage.get('drop')).toBeNull()
      expect(await storage.get('keep')).toBe('yes')
    })

    it('handles JSON, Unicode and special-character values cleanly', async () => {
      const storage = await options.make()
      const payload = JSON.stringify({ name: 'مرحبا — 日本語 🔐', quote: 'a"b\'c\\d' })

      await storage.set('user:unicode:1', payload)

      expect(await storage.get('user:unicode:1')).toBe(payload)
    })

    it('expires a key after its TTL', async ({ skip }) => {
      if (!options.advanceTime && minTtl > 1)
        return skip('provide advanceTime for backends with minTtl > 1s')

      const storage = await options.make()
      if (options.advanceTime) {
        const ttl = Math.max(10, minTtl)
        await storage.set('ephemeral', 'alive', ttl)
        await options.advanceTime((ttl - 1) * 1000)
        expect(await storage.get('ephemeral')).toBe('alive')
        await options.advanceTime(2000)
        expect(await storage.get('ephemeral')).toBeNull()
      } else {
        await storage.set('ephemeral', 'alive', 0.05)
        await new Promise((resolve) => setTimeout(resolve, 80))
        expect(await storage.get('ephemeral')).toBeNull()
      }
    })

    it('increments sequentially and atomically under concurrency when supported', async ({
      skip,
    }) => {
      const storage = await options.make()
      if (typeof storage.increment !== 'function') return skip('backend has no atomic increment')
      const increment = storage.increment.bind(storage)

      const counts = await Promise.all(
        Array.from({ length: 10 }, () => increment('counter:race', Math.max(60, minTtl))),
      )

      expect([...counts].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    })

    it('preserves the original TTL across subsequent increments', async ({ skip }) => {
      const storage = await options.make()
      if (typeof storage.increment !== 'function') return skip('backend has no atomic increment')
      if (!options.advanceTime) return skip('requires advanceTime for deterministic TTL window')
      const increment = storage.increment.bind(storage)
      const ttl = Math.max(20, minTtl)

      expect(await increment('counter:ttl', ttl)).toBe(1)
      await options.advanceTime((ttl / 2) * 1000)
      expect(await increment('counter:ttl', ttl)).toBe(2)
      await options.advanceTime((ttl / 2 + 1) * 1000)
      expect(await increment('counter:ttl', ttl)).toBe(1)
    })
  })
}
