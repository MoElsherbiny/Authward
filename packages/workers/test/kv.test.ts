import { runSecondaryStorageSuite } from '@authward/test-utils'
import { describe, expect, it } from 'vitest'
import { kvStorage } from '../src/kv-storage'
import { fakeKV } from './fakes'

let suiteTime = 1_000_000
runSecondaryStorageSuite({
  name: 'kvStorage',
  minTtl: 60,
  make: () => {
    suiteTime = 1_000_000
    return kvStorage(fakeKV({ now: () => suiteTime }).kv)
  },
  advanceTime: (ms) => {
    suiteTime += ms
  },
})

describe('kvStorage', () => {
  it('stores, reads and deletes under a prefix', async () => {
    // Arrange
    const { kv, entries } = fakeKV()
    const storage = kvStorage(kv)

    // Act
    await storage.set('session:a', 'one')
    const read = await storage.get('session:a')
    await storage.delete('session:a')

    // Assert
    expect(read).toBe('one')
    expect(await storage.get('session:a')).toBeNull()
    expect(entries.size).toBe(0)
  })

  it('raises an expiry under 60 seconds to 60, since KV refuses less', async () => {
    // Arrange
    const { kv, puts } = fakeKV()
    const storage = kvStorage(kv, { prefix: 'app:' })

    // Act
    await storage.set('k', 'v', 10)
    await storage.set('long', 'v', 3600.2)

    // Assert
    expect(puts).toEqual([
      { key: 'app:k', ttl: 60 },
      { key: 'app:long', ttl: 3601 },
    ])
  })

  it('forgets a key once its expiry passes', async () => {
    // Arrange
    let now = 1_000_000
    const { kv } = fakeKV({ now: () => now })
    const storage = kvStorage(kv)
    await storage.set('k', 'v', 120)

    // Act
    now += 121_000

    // Assert
    expect(await storage.get('k')).toBeNull()
  })
})
