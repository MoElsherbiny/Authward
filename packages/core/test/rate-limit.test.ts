import { describe, expect, it } from 'vitest'
import { createAuth } from '../src/create-auth'
import type { AuthOptions } from '../src/options/types'
import { BASE } from './fixtures/email-auth'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'
import { fakeStorage } from './fixtures/fake-storage'

function limitedAuth(extra: Partial<AuthOptions> = {}) {
  const adapter = fakeAdapter()
  const auth = createAuth({
    secret: TEST_SECRET,
    database: adapter,
    baseURL: BASE,
    advanced: { ipAddressHeaders: ['x-client-ip'] },
    ...extra,
  })
  return { auth, adapter }
}

function call(path: string, ip?: string): Request {
  const headers = new Headers(ip ? { 'x-client-ip': ip } : {})
  return new Request(`${BASE}/api/auth${path}`, { headers })
}

async function statuses(
  handler: (r: Request) => Promise<Response>,
  path: string,
  n: number,
  ip = '203.0.113.9',
) {
  const out: number[] = []
  for (let i = 0; i < n; i++) out.push((await handler(call(path, ip))).status)
  return out
}

describe('rate limits', () => {
  it('answers 429 with retry-after once a client goes over the default limit', async () => {
    // Arrange
    const { auth } = limitedAuth({ rateLimit: { window: 60, max: 2 } })

    // Act
    const codes = await statuses(auth.handler, '/ok', 3)
    const last = await auth.handler(call('/ok', '203.0.113.9'))

    // Assert
    expect(codes).toEqual([200, 200, 429])
    expect(Number(last.headers.get('retry-after'))).toBeGreaterThan(0)
    expect((await last.json()).code).toBe('TOO_MANY_REQUESTS')
  })

  it('counts every address in one IPv6 /64 as one client', async () => {
    // Arrange
    const { auth } = limitedAuth({ rateLimit: { window: 60, max: 1 } })
    await auth.handler(call('/ok', '2001:db8:1:2::1'))

    // Act
    const rotated = await auth.handler(call('/ok', '2001:db8:1:2:9999::42'))

    // Assert
    expect(rotated.status).toBe(429)
  })

  it('counts each IP on its own', async () => {
    // Arrange
    const { auth } = limitedAuth({ rateLimit: { window: 60, max: 1 } })
    await auth.handler(call('/ok', '203.0.113.1'))

    // Act
    const other = await auth.handler(call('/ok', '203.0.113.2'))

    // Assert
    expect(other.status).toBe(200)
  })

  it('uses the strict rule of 3 tries in 10 seconds for sign-in paths', async () => {
    // Arrange
    const { auth } = limitedAuth()

    const signIn = () =>
      new Request(`${BASE}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { 'x-client-ip': '203.0.113.9', origin: BASE, 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'a@b.co', password: 'wrong password' }),
      })

    // Act
    const codes: number[] = []
    for (let i = 0; i < 4; i++) codes.push((await auth.handler(signIn())).status)

    // Assert
    expect(codes.slice(0, 3)).not.toContain(429)
    expect(codes[3]).toBe(429)
  })

  it('lets a custom rule turn limits off for a path', async () => {
    // Arrange
    const { auth } = limitedAuth({ rateLimit: { max: 1, customRules: { '/ok': false } } })

    // Act
    const codes = await statuses(auth.handler, '/ok', 3)

    // Assert
    expect(codes).toEqual([200, 200, 200])
  })

  it('skips limits when no client IP is known', async () => {
    // Arrange
    const { auth } = limitedAuth({ advanced: {}, rateLimit: { max: 1 } })

    // Act
    const first = await auth.handler(call('/ok'))
    const second = await auth.handler(call('/ok'))

    // Assert
    expect([first.status, second.status]).toEqual([200, 200])
  })

  it('never limits auth.api calls', async () => {
    // Arrange
    const { auth } = limitedAuth({ rateLimit: { max: 1 } })
    const headers = new Headers({ 'x-client-ip': '203.0.113.9' })

    // Act
    await auth.api.ok({ headers })
    const second = await auth.api.ok({ headers })

    // Assert
    expect(second).toEqual({ ok: true })
  })

  it('keeps counters in the database when asked', async () => {
    // Arrange
    const { auth, adapter } = limitedAuth({ rateLimit: { max: 1, storage: 'database' } })

    // Act
    const codes = await statuses(auth.handler, '/ok', 2)

    // Assert
    expect(codes).toEqual([200, 429])
    expect(adapter.tables.rateLimit?.[0]?.count).toBe(2)
  })

  it('keeps counters in secondary storage when it is set', async () => {
    // Arrange
    const storage = fakeStorage()
    const { auth } = limitedAuth({ secondaryStorage: storage, rateLimit: { max: 1 } })

    // Act
    const codes = await statuses(auth.handler, '/ok', 2)

    // Assert
    expect(codes).toEqual([200, 429])
    expect([...storage.entries.keys()].some((key) => key.startsWith('rate-limit:'))).toBe(true)
  })

  it('keeps counters in the database when secondary storage cannot count atomically', async () => {
    // Arrange
    const storage = fakeStorage(Date.now, { atomic: false })
    const { auth, adapter } = limitedAuth({ secondaryStorage: storage, rateLimit: { max: 1 } })

    // Act
    const codes = await statuses(auth.handler, '/ok', 2)

    // Assert
    expect(codes).toEqual([200, 429])
    expect(adapter.tables.rateLimit?.[0]?.count).toBe(2)
    expect([...storage.entries.keys()].some((key) => key.startsWith('rate-limit:'))).toBe(false)
  })

  it('refuses secondary-storage limits on a store without increment', () => {
    // Arrange
    const storage = fakeStorage(Date.now, { atomic: false })

    // Act
    const create = () =>
      limitedAuth({ secondaryStorage: storage, rateLimit: { storage: 'secondary-storage' } })

    // Assert
    expect(create).toThrow(/increment/)
  })

  it('never lets parallel requests share a secondary-storage count', async () => {
    // Arrange
    const storage = fakeStorage()
    const { auth } = limitedAuth({ secondaryStorage: storage, rateLimit: { max: 3 } })

    // Act
    const responses = await Promise.all(
      Array.from({ length: 12 }, () => auth.handler(call('/ok', '203.0.113.9'))),
    )
    const codes = responses.map((response) => response.status)

    // Assert
    expect(codes.filter((code) => code === 200)).toHaveLength(3)
  })

  it('uses a custom counter store when one is given', async () => {
    // Arrange
    const keys: string[] = []
    const store = {
      async hit(key: string, rule: { window: number }, now: number) {
        keys.push(key)
        return { count: keys.length, resetAt: now + rule.window * 1000 }
      },
    }
    const { auth } = limitedAuth({ rateLimit: { max: 1, store } })

    // Act
    const codes = await statuses(auth.handler, '/ok', 2)

    // Assert
    expect(codes).toEqual([200, 429])
    expect(keys).toHaveLength(2)
  })

  it('refuses a custom store without hit', () => {
    // Act
    const make = () => limitedAuth({ rateLimit: { store: {} as never } })

    // Assert
    expect(make).toThrow(/rateLimit.store/)
  })

  it('refuses secondary-storage counters without secondaryStorage', () => {
    // Act
    const make = () => limitedAuth({ rateLimit: { storage: 'secondary-storage' } })

    // Assert
    expect(make).toThrow(/secondaryStorage is not set/)
  })

  it('refuses a rule that is not whole numbers', () => {
    // Act
    const make = () => limitedAuth({ rateLimit: { customRules: { '/ok': { window: 0, max: 1 } } } })

    // Assert
    expect(make).toThrow(/whole numbers/)
  })
})
