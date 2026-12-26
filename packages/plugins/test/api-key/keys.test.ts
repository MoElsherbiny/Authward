import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiKey } from '../../src/api-key/plugin'
import { apiKeyAuth } from '../fixtures/api-key'

afterEach(() => void vi.useRealTimers())

type Created = { key: string; apiKey: { id: string; start: string; expiresAt: string } }

describe('apiKey for a user', () => {
  it('shows a new key once and stores only its hash', async () => {
    // Arrange
    const { auth, person, events } = apiKeyAuth()
    const ada = await person('Ada')

    // Act
    const made = await ada.browser.json<Created>('/api-key/create', { body: { name: 'CI' } })
    const list = await ada.browser.json<{ apiKeys: Record<string, unknown>[] }>('/api-key/list')
    const context = await auth.$context
    const rows = await context.store.findMany<Record<string, unknown>>('apiKey')

    // Assert
    expect(made.status).toBe(200)
    expect(made.data.key).toMatch(/^agk_[A-Za-z0-9_-]{43}$/)
    expect(made.data.apiKey.start).toBe(made.data.key.slice(0, 8))
    expect(JSON.stringify(list.data)).not.toContain(made.data.key)
    expect(list.data.apiKeys[0]).not.toHaveProperty('keyHash')
    expect(JSON.stringify(rows)).not.toContain(made.data.key)
    expect(new Date(made.data.apiKey.expiresAt).getTime()).toBeGreaterThan(
      Date.now() + 89 * 86_400_000,
    )
    expect(events.some((event) => event.type === 'api-key.created')).toBe(true)
  })

  it('keeps every route to the owner of the key', async () => {
    // Arrange
    const { person } = apiKeyAuth()
    const ada = await person('Ada')
    const eve = await person('Eve')
    const made = await ada.browser.json<Created>('/api-key/create', { body: { name: 'CI' } })
    const keyId = made.data.apiKey.id

    // Act
    const answers = [
      await eve.browser.call(`/api-key/get?keyId=${keyId}`),
      await eve.browser.call('/api-key/update', { body: { keyId, enabled: false } }),
      await eve.browser.call('/api-key/rotate', { body: { keyId } }),
      await eve.browser.call('/api-key/delete', { body: { keyId } }),
    ]
    const eveList = await eve.browser.json<{ apiKeys: unknown[] }>('/api-key/list')
    const still = await ada.browser.json<{ enabled: boolean }>(`/api-key/get?keyId=${keyId}`)

    // Assert
    expect(answers.map((answer) => answer.status)).toEqual([404, 404, 404, 404])
    expect(eveList.data.apiKeys).toEqual([])
    expect(still.data.enabled).toBe(true)
  })

  it('refuses every route without a session', async () => {
    // Arrange
    const { auth } = apiKeyAuth()
    const { Browser } = await import('../fixtures/harness')
    const nobody = new Browser(auth)

    // Act
    const answers = [
      await nobody.call('/api-key/create', { body: { name: 'x' } }),
      await nobody.call('/api-key/list'),
      await nobody.call('/api-key/get?keyId=k'),
      await nobody.call('/api-key/update', { body: { keyId: 'k' } }),
      await nobody.call('/api-key/rotate', { body: { keyId: 'k' } }),
      await nobody.call('/api-key/delete', { body: { keyId: 'k' } }),
      await nobody.call('/api-key/verify', { body: { key: 'agk_x' } }),
      await nobody.call('/api-key/issue', { body: { userId: 'u', name: 'x' } }),
    ]

    // Assert
    expect(answers.slice(0, 6).map((answer) => answer.status)).toEqual([
      401, 401, 401, 401, 401, 401,
    ])
    expect(answers.slice(6).map((answer) => answer.status)).toEqual([404, 404])
  })

  it('lets users ask only for grantable permissions, and never for limits', async () => {
    // Arrange
    const { person } = apiKeyAuth({
      defaultPermissions: { profile: ['read'] },
      grantablePermissions: { project: ['read'] },
    })
    const ada = await person('Ada')

    // Act
    const allowed = await ada.browser.json<{ apiKey: { permissions: unknown } }>(
      '/api-key/create',
      {
        body: { name: 'read', permissions: { project: ['read'] } },
      },
    )
    const refused = await ada.browser.call('/api-key/create', {
      body: { name: 'write', permissions: { project: ['write'] } },
    })
    const sneaky = await ada.browser.json<{ apiKey: { rateLimit: unknown } }>('/api-key/create', {
      body: { name: 'unlimited', rateLimit: null, enabled: true, userId: 'someone' },
    })

    // Assert
    expect(allowed.data.apiKey.permissions).toEqual({ profile: ['read'], project: ['read'] })
    expect(refused.status).toBe(403)
    expect(sneaky.data.apiKey.rateLimit).toEqual({ window: 60, max: 100 })
  })

  it('refuses keys that never expire or live too long', async () => {
    // Arrange
    const { person } = apiKeyAuth({ maxExpiresIn: 86_400 * 30, defaultExpiresIn: 86_400 })
    const ada = await person('Ada')

    // Act
    const never = await ada.browser.call('/api-key/create', {
      body: { name: 'a', expiresIn: null },
    })
    const long = await ada.browser.call('/api-key/create', {
      body: { name: 'b', expiresIn: 86_400 * 31 },
    })
    const ok = await ada.browser.call('/api-key/create', { body: { name: 'c', expiresIn: 3600 } })

    // Assert
    expect([never.status, long.status, ok.status]).toEqual([400, 400, 200])
  })

  it('needs a recent sign-in to make or rotate a key, and caps keys per user', async () => {
    // Arrange
    const { person } = apiKeyAuth({ maxKeysPerUser: 1 })
    const ada = await person('Ada')
    const made = await ada.browser.json<Created>('/api-key/create', { body: { name: 'one' } })
    const second = await ada.browser.call('/api-key/create', { body: { name: 'two' } })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 86_400_000 })

    // Act
    const late = await ada.browser.call('/api-key/rotate', { body: { keyId: made.data.apiKey.id } })

    // Assert
    expect(second.status).toBe(400)
    expect(late.status).toBe(403)
  })

  it('validates its options at start-up', () => {
    // Act and assert
    expect(() => apiKey({ prefix: 'Bad Prefix' })).toThrow('prefix')
    expect(() => apiKey({ defaultExpiresIn: 10 })).toThrow('defaultExpiresIn')
    expect(() => apiKey({ grantablePermissions: { 'Pro ject': ['read'] } })).toThrow('lower-case')
    expect(() => apiKey({ rateLimit: { window: 0, max: 1 } })).toThrow('rateLimit.window')
  })
})
