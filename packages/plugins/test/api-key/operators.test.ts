import { afterEach, describe, expect, it, vi } from 'vitest'
import type { apiKey } from '../../src/index'
import { apiKeyAuth } from '../fixtures/api-key'
import type { Browser } from '../fixtures/harness'

type Code = { code: string }
type Made = { key: string; apiKey: { id: string; userId: string | null; expiresAt: string | null } }
type Options = Parameters<typeof apiKey>[0]

afterEach(() => void vi.useRealTimers())
const eq = (field: string, value: unknown) => [{ field, value }]

async function withKey(options: Options = {}) {
  // These tests move the clock by hours, which has nothing to do with how fresh a session is.
  const setup = apiKeyAuth(options, { session: { freshAge: 86_400 } })
  const ada = await setup.person('Ada')
  const made = await ada.browser.json<Made>('/api-key/create', { body: { name: 'CI' } })
  const verify = (key: string) => setup.auth.api.verifyApiKey({ body: { key } })
  const rotate = (body: object = {}) =>
    ada.browser.json<Made & Code>('/api-key/rotate', {
      body: { keyId: made.data.apiKey.id, ...body },
    })
  return { ...setup, ada, key: made.data.key, keyId: made.data.apiKey.id, verify, rotate }
}

describe('counting uses of a key', () => {
  it.each([{ rateLimit: { window: 60, max: 100 } }, { rateLimit: false as const }])(
    'accepts every parallel use under the limit: %o',
    async (options) => {
      // Arrange
      const { auth, key, keyId, verify } = await withKey(options)

      // Act
      const results = await Promise.all(Array.from({ length: 30 }, () => verify(key)))

      // Assert
      expect(results.every((result) => result.valid)).toBe(true)
      const { store } = await auth.$context
      const row = await store.findOne<{ requestCount: number }>('apiKey', eq('id', keyId))
      expect(row?.requestCount).toBe(30)
    },
  )

  it('accepts exactly as many as the limit when more arrive at once', async () => {
    // Arrange
    const { key, verify } = await withKey({ rateLimit: { window: 60, max: 7 } })

    // Act
    const results = await Promise.all(Array.from({ length: 25 }, () => verify(key)))

    // Assert
    expect(results.filter((result) => result.valid)).toHaveLength(7)
  })
})

describe('rotating a key', () => {
  it('refuses an expired key instead of reviving it', async () => {
    // Arrange
    const { key, rotate, verify, ada } = await withKey({ defaultExpiresIn: 3600 })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 7_200_000 })
    const expired = await verify(key)

    // Act
    const rotated = await rotate()

    // Assert
    expect(ada.id).toBeTruthy()
    expect(expired).toMatchObject({ valid: false, error: 'API_KEY_EXPIRED' })
    expect(rotated.status).toBe(400)
    expect(rotated.data.code).toBe('API_KEY_EXPIRED')
  })

  it('refuses a key that is turned off', async () => {
    // Arrange
    const { ada, keyId, rotate } = await withKey()
    await ada.browser.json('/api-key/update', { body: { keyId, enabled: false } })

    // Act
    const rotated = await rotate()

    // Assert
    expect(rotated.data.code).toBe('API_KEY_TURNED_OFF')
  })

  it('keeps the old secret for the grace period only when asked', async () => {
    // Arrange
    const { key, rotate, verify } = await withKey()

    // Act
    const second = await rotate({ gracePeriod: 600 })
    const during = await verify(key)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 601_000 })
    const after = await verify(key)
    const third = await rotate()
    const atOnce = await verify(second.data.key)

    // Assert
    expect([during.valid, after.valid, atOnce.valid]).toEqual([true, false, false])
    expect((await verify(third.data.key)).valid).toBe(true)
  })
})

describe('operators', () => {
  it('list and revoke any key, and its owner cannot undo that', async () => {
    // Arrange
    const { auth, ada, events, key, keyId, verify } = await withKey()

    // Act
    const listed = await auth.api.listApiKeysFor({ query: { userId: ada.id } })
    await auth.api.revokeApiKey({ body: { keyId } })
    const revoked = await verify(key)
    const undo = await ada.browser.json<Code>('/api-key/update', { body: { keyId, enabled: true } })
    await auth.api.manageApiKey({
      body: { keyId, enabled: true, permissions: { project: ['read'] }, rateLimit: null },
    })
    const restored = await verify(key)

    // Assert
    expect(listed).toMatchObject({ total: 1, items: [{ id: keyId }] })
    expect(revoked).toEqual({ valid: false, error: 'API_KEY_DISABLED' })
    expect(undo.data.code).toBe('API_KEY_LOCKED')
    expect(restored).toMatchObject({
      valid: true,
      key: { permissions: { project: ['read'] }, rateLimit: null },
    })
    expect(events.map((event) => event.type)).toContain('api-key.revoked')
  })

  it('can do so as a signed-in admin, never as a user', async () => {
    // Arrange
    const { auth, ada, key, keyId, person, verify } = await withKey()
    const boss = await person('Boss')
    await (await auth.$context).store.update('user', eq('id', boss.id), { role: 'admin' })
    const revoke = (browser: Browser) =>
      browser.json<Code>('/admin/revoke-api-key', { body: { keyId } })

    // Act
    const byUser = await revoke(ada.browser)
    const list = await boss.browser.json<{ total: number }>(`/admin/list-api-keys?userId=${ada.id}`)
    const byAdmin = await revoke(boss.browser)

    // Assert
    expect(byUser.data.code).toBe('ADMIN_PERMISSION_DENIED')
    expect([list.data.total, byAdmin.status]).toEqual([1, 200])
    expect((await verify(key)).valid).toBe(false)
  })
})
