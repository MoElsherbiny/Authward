import { describe, expect, it } from 'vitest'
import { fakeAdapter, TEST_SECRET } from '../../test/fixtures/fake-adapter'
import { createAuth } from '../create-auth'
import { createEndpoint } from '../http/endpoint'
import { STRICT_PATHS } from './rules'
import { memoryRateLimitStore } from './stores'

const BASE = 'http://app.test'

describe('memoryRateLimitStore', () => {
  it('evicts the oldest key when reaching its hard cap after pruning expired entries', async () => {
    // Arrange
    const store = memoryRateLimitStore(2)
    const rule = { window: 60, max: 5 }

    // Act
    await store.hit('k1', rule, 1000)
    await store.hit('k2', rule, 1000)
    await store.hit('k3', rule, 1000)
    const k1Again = await store.hit('k1', rule, 1000)

    // Assert
    expect(k1Again.count).toBe(1)
  })

  it('prunes expired keys before evicting live ones', async () => {
    // Arrange
    const store = memoryRateLimitStore(2)
    const rule = { window: 10, max: 5 }

    // Act
    await store.hit('expired', rule, 0)
    await store.hit('live', rule, 5_000)
    await store.hit('fresh', rule, 11_000)
    const liveAgain = await store.hit('live', rule, 11_000)

    // Assert: live was NOT evicted because expired was pruned first
    expect(liveAgain.count).toBe(2)
  })
})

describe('canonical route rate-limiting', () => {
  it('rate-limits by canonical route path so parameter variations share one bucket', async () => {
    // Arrange
    const keys: string[] = []
    const store = {
      async hit(key: string, rule: { window: number }, now: number) {
        keys.push(key)
        return { count: keys.length, resetAt: now + rule.window * 1000 }
      },
    }
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      baseURL: BASE,
      advanced: { ipAddressHeaders: ['x-client-ip'] },
      plugins: [
        {
          id: 'param-test',
          endpoints: {
            getItem: createEndpoint('/items/:id', { method: 'GET' }, () => ({ ok: true })),
          },
        },
      ],
      rateLimit: { max: 1, store },
    })
    const call = (path: string) =>
      new Request(`${BASE}/api/auth${path}`, { headers: { 'x-client-ip': '203.0.113.9' } })

    // Act
    const first = await auth.handler(call('/items/1'))
    const second = await auth.handler(call('/items/2'))

    // Assert
    expect(first.status).toBe(200)
    expect(second.status).toBe(429)
    expect(keys).toEqual(['203.0.113.9|/items/:id', '203.0.113.9|/items/:id'])
  })

  it('does not hardcode plugin paths like /two-factor/* in core STRICT_PATHS', () => {
    expect(STRICT_PATHS).not.toContain('/two-factor/*')
  })
})
