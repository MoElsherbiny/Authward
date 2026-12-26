import { describe, expect, it } from 'vitest'
import { createEndpoint } from '../src/http/endpoint'
import type { AuthPlugin } from '../src/plugins/types'
import { databaseRateLimitStore } from '../src/rate-limit/stores'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'
import { fakeStorage } from './fixtures/fake-storage'

const counts: number[] = []

const racePlugin: AuthPlugin = {
  id: 'race-test',
  endpoints: {
    hits: createEndpoint('/race/hits', { method: 'POST' }, async (ctx) => {
      const store = databaseRateLimitStore(ctx.context.store)
      const rule = { window: 60, max: 100 }
      counts.push((await store.hit('k', rule, 1000)).count)
      const all = await Promise.all(Array.from({ length: 12 }, () => store.hit('k', rule, 1000)))
      counts.push(...all.map((hit) => hit.count))
      return { status: true }
    }),
  },
}

describe('limits under parallel requests', () => {
  it('never lets two parallel hits share a count, and limits the rest', async () => {
    // Arrange
    counts.length = 0
    const { auth } = emailAuth({
      plugins: [racePlugin],
      rateLimit: { enabled: false, storage: 'database' },
    })

    // Act
    await auth.handler(request('/race/hits', { body: {} }))

    // Assert
    const counted = counts.filter((count) => count < Number.MAX_SAFE_INTEGER)
    expect(new Set(counted).size).toBe(counted.length)
    expect(counts).toHaveLength(13)
  })

  it.each([
    ['memory', {}],
    ['database', { storage: 'database' as const }],
    ['secondary storage', { secondary: true }],
  ])('checks at most maxFailures passwords from a parallel burst in %s', async (_, where) => {
    // Arrange
    const { auth } = emailAuth({
      ...('secondary' in where ? { secondaryStorage: fakeStorage() } : {}),
      emailAndPassword: { enabled: true, lockout: { maxFailures: 3, window: 600, duration: 900 } },
      rateLimit: { enabled: false, ...('storage' in where ? { storage: where.storage } : {}) },
    })
    await signUp(auth)
    const attempt = (password: string) =>
      auth.handler(request('/sign-in/email', { body: { email: 'ada@example.com', password } }))

    // Act
    const wrong = Array.from({ length: 9 }, (_, i) => attempt(`wrong password ${i}`))
    const responses = await Promise.all([...wrong, attempt(PASSWORD)])

    // Assert
    const codes = responses.map((response) => response.status)
    expect(codes.filter((code) => code !== 429)).toHaveLength(3)
    expect(codes.at(-1)).toBe(429)
  })
})
