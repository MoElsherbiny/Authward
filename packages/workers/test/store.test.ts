import { runSecondaryStorageSuite } from '@authward/test-utils'
import { describe, expect, it } from 'vitest'
import { durableObjectRateLimit, durableObjectStorage } from '../src/store-client'
import { AuthwardStore } from '../src/store-object'
import { fakeObjectStorage, fakeStoreNamespace } from './fakes'

runSecondaryStorageSuite({
  name: 'durableObjectStorage',
  make: () => durableObjectStorage(fakeStoreNamespace().namespace),
})

const RULE = { window: 60, max: 5 }

function post(body: unknown, method = 'POST'): Request {
  return new Request('https://authward-store/', {
    method,
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  })
}

describe('durableObjectStorage', () => {
  it('stores, reads and deletes, with the change seen at once', async () => {
    // Arrange
    const { namespace } = fakeStoreNamespace()
    const storage = durableObjectStorage(namespace)

    // Act
    await storage.set('session:a', 'one', 300)
    const read = await storage.get('session:a')
    await storage.delete('session:a')

    // Assert
    expect(read).toBe('one')
    expect(await storage.get('session:a')).toBeNull()
  })

  it('treats an expired key as gone, and the alarm removes it', async () => {
    // Arrange
    const state = fakeObjectStorage()
    const store = new AuthwardStore({ storage: state.storage })
    await store.fetch(post({ op: 'set', key: 'old', value: 'v', ttl: 0.001 }))
    await store.fetch(post({ op: 'set', key: 'new', value: 'v', ttl: 600 }))
    await store.fetch(post({ op: 'set', key: 'forever', value: 'v' }))
    await new Promise((resolve) => setTimeout(resolve, 5))

    // Act
    const read = await (await store.fetch(post({ op: 'get', key: 'old' }))).json()
    await store.alarm()

    // Assert
    expect(read).toEqual({ value: null })
    expect(state.keys()).toEqual(['kv:forever', 'kv:new'])
    expect(state.alarm.at).toBeGreaterThan(Date.now() + 590_000)
    expect(state.plans.filter((plan) => plan.startsWith('SCAN') && !/INDEX/.test(plan))).toEqual([])
  })

  it('sweeps at most once a minute, however soon keys expire', async () => {
    // Arrange
    const state = fakeObjectStorage()
    const store = new AuthwardStore({ storage: state.storage })
    const start = Date.now()

    // Act
    await store.fetch(post({ op: 'set', key: 'a', value: 'v', ttl: 1 }))
    const first = Number(state.alarm.at)
    state.alarm.at = null
    await store.fetch(post({ op: 'set', key: 'b', value: 'v', ttl: 0.5 }))
    await store.alarm()

    // Assert
    expect(first - start).toBeGreaterThanOrEqual(60_000)
    expect(Number(state.alarm.at) - start).toBeGreaterThanOrEqual(60_000)
  })

  it('makes a new stub for every call, and tries once more when the error allows it', async () => {
    // Arrange
    const { namespace } = fakeStoreNamespace()
    let made = 0
    let failures: object[] = []
    const storage = durableObjectStorage({
      idFromName: namespace.idFromName,
      get(id) {
        made += 1
        const stub = namespace.get(id)
        return {
          fetch: async (input, init) => {
            const failure = failures.shift()
            if (failure) throw Object.assign(new Error('lost'), failure)
            return stub.fetch(input, init)
          },
        }
      },
    })

    // Act
    await storage.set('k', 'v')
    await storage.get('k')
    const calls = made
    failures = [{ retryable: true }]
    const retried = await storage.get('k')

    // Assert
    expect([calls, retried, made]).toEqual([2, 'v', 4])
    failures = [{ retryable: true, overloaded: true }]
    await expect(storage.get('k')).rejects.toThrow('lost')
    failures = [{}]
    await expect(storage.get('k')).rejects.toThrow('lost')
    expect(made).toBe(6)
  })

  it('keeps rate limits on other objects than sessions', async () => {
    const { namespace, objects } = fakeStoreNamespace()

    await durableObjectStorage(namespace, { shards: 1 }).set('k', 'v')
    await durableObjectRateLimit(namespace, { shards: 1 }).hit('k', RULE, Date.now())

    expect([...objects.keys()]).toEqual(['authward:0', 'authward-limits:0'])
  })

  it('keeps each key on one object and spreads keys over several', async () => {
    // Arrange
    const { namespace, objects } = fakeStoreNamespace()
    const storage = durableObjectStorage(namespace, { shards: 4 })

    // Act
    for (let i = 0; i < 40; i += 1) await storage.set(`key-${i}`, String(i))
    const reads = await Promise.all(Array.from({ length: 40 }, (_, i) => storage.get(`key-${i}`)))

    // Assert
    expect(reads).toEqual(Array.from({ length: 40 }, (_, i) => String(i)))
    expect(objects.size).toBe(4)
    expect([...objects.keys()].sort()).toEqual([
      'authward:0',
      'authward:1',
      'authward:2',
      'authward:3',
    ])
  })

  it('counts parallel increments one by one, keeping the first expiry', async () => {
    // Arrange
    const storage = durableObjectStorage(fakeStoreNamespace().namespace)

    // Act
    const counts = await Promise.all(
      Array.from({ length: 10 }, () => storage.increment?.('lockout:k', 60)),
    )

    // Assert
    expect([...counts].sort((a, b) => Number(a) - Number(b))).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ])
    expect(await storage.get('lockout:k')).toBe('10')
  })

  it('refuses a bad shard count', () => {
    // Act
    const make = () => durableObjectStorage(fakeStoreNamespace().namespace, { shards: 0 })

    // Assert
    expect(make).toThrow(/shards/)
  })
})

describe('durableObjectRateLimit', () => {
  it('counts requests at the same moment one by one, so none slip past the limit', async () => {
    // Arrange
    const { namespace } = fakeStoreNamespace()
    const limiter = durableObjectRateLimit(namespace)
    const now = Date.now()

    // Act
    const hits = await Promise.all(
      Array.from({ length: 20 }, () => limiter.hit('ip:/sign-in', RULE, now)),
    )

    // Assert
    expect(hits.map((hit) => hit.count).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 20 }, (_, i) => i + 1),
    )
  })

  it('starts a new window once the old one ends', async () => {
    // Arrange
    const limiter = durableObjectRateLimit(fakeStoreNamespace().namespace)
    const start = Date.now()
    await limiter.hit('k', RULE, start)
    await limiter.hit('k', RULE, start + 1000)

    // Act
    const later = await limiter.hit('k', RULE, start + 61_000)

    // Assert
    expect(later).toEqual({ count: 1, resetAt: start + 121_000 })
  })

  it('throws when the store refuses, so a broken store never lets requests through', async () => {
    // Arrange
    const limiter = durableObjectRateLimit({
      idFromName: (name) => name,
      get: () => ({ fetch: async () => new Response(null, { status: 500 }) }),
    })

    // Act
    const hit = limiter.hit('k', RULE, Date.now())

    // Assert
    await expect(hit).rejects.toThrow(/answered 500/)
  })
})
