import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiKeyAuth } from '../fixtures/api-key'

afterEach(() => void vi.useRealTimers())

type Created = { key: string; apiKey: { id: string } }

async function setUp(options: Parameters<typeof apiKeyAuth>[0] = {}) {
  const setup = apiKeyAuth(options)
  const ada = await setup.person('Ada')
  const issued = (await setup.auth.api.issueApiKey({
    body: { userId: ada.id, name: 'service', permissions: { project: ['read'] } },
  })) as Created
  return { ...setup, ada, issued }
}

describe('verifyApiKey', () => {
  it('accepts a good key, checks permissions and counts each use', async () => {
    // Arrange
    const { auth, issued } = await setUp()

    // Act
    const good = await auth.api.verifyApiKey({
      body: { key: issued.key, permissions: { project: ['read'] } },
    })
    const forbidden = await auth.api.verifyApiKey({
      body: { key: issued.key, permissions: { project: ['delete'] } },
    })
    const proto = await auth.api.verifyApiKey({
      body: { key: issued.key, permissions: { constructor: ['read'] } },
    })
    const after = await auth.api.verifyApiKey({ body: { key: issued.key } })

    // Assert
    expect(good).toMatchObject({ valid: true, key: { id: issued.apiKey.id, requestCount: 0 } })
    expect(forbidden).toEqual({ valid: false, error: 'API_KEY_FORBIDDEN' })
    expect(proto).toEqual({ valid: false, error: 'API_KEY_FORBIDDEN' })
    expect(after).toMatchObject({ valid: true, key: { requestCount: 1 } })
    expect(JSON.stringify(good)).not.toContain(issued.key)
  })

  it('refuses wrong, changed and foreign keys the same way', async () => {
    // Arrange
    const { auth, issued } = await setUp()
    const changed = `${issued.key.slice(0, -1)}${issued.key.endsWith('A') ? 'B' : 'A'}`

    // Act
    const answers = await Promise.all(
      [changed, 'agk_', 'nope', `${issued.key}x`, 'x'.repeat(500)].map((key) =>
        auth.api.verifyApiKey({ body: { key } }),
      ),
    )

    // Assert
    for (const answer of answers) expect(answer).toEqual({ valid: false, error: 'INVALID_API_KEY' })
  })

  it('stops a disabled, expired, rotated or deleted key at once', async () => {
    // Arrange
    const { auth, ada, issued } = await setUp({ grantablePermissions: { project: ['read'] } })
    const keyId = issued.apiKey.id

    // Act
    await ada.browser.call('/api-key/update', { body: { keyId, enabled: false } })
    const disabled = await auth.api.verifyApiKey({ body: { key: issued.key } })
    await ada.browser.call('/api-key/update', { body: { keyId, enabled: true } })
    const rotated = await ada.browser.json<Created>('/api-key/rotate', { body: { keyId } })
    const old = await auth.api.verifyApiKey({ body: { key: issued.key } })
    const fresh = await auth.api.verifyApiKey({ body: { key: rotated.data.key } })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 91 * 86_400_000 })
    const expired = await auth.api.verifyApiKey({ body: { key: rotated.data.key } })
    vi.useRealTimers()
    await ada.browser.call('/api-key/delete', { body: { keyId } })
    const deleted = await auth.api.verifyApiKey({ body: { key: rotated.data.key } })

    // Assert
    expect(disabled).toEqual({ valid: false, error: 'API_KEY_DISABLED' })
    expect(old).toEqual({ valid: false, error: 'INVALID_API_KEY' })
    expect(fresh).toMatchObject({ valid: true })
    expect(expired).toEqual({ valid: false, error: 'API_KEY_EXPIRED' })
    expect(deleted).toEqual({ valid: false, error: 'INVALID_API_KEY' })
  })

  it('holds each key to its own request limit', async () => {
    // Arrange
    const { auth, issued, ada } = await setUp({ rateLimit: { window: 60, max: 2 } })
    const other = (await auth.api.issueApiKey({
      body: { userId: ada.id, name: 'other' },
    })) as Created

    // Act
    const first = await auth.api.verifyApiKey({ body: { key: issued.key } })
    const second = await auth.api.verifyApiKey({ body: { key: issued.key } })
    const third = await auth.api.verifyApiKey({ body: { key: issued.key } })
    const neighbour = await auth.api.verifyApiKey({ body: { key: other.key } })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61_000 })
    const later = await auth.api.verifyApiKey({ body: { key: issued.key } })

    // Assert
    expect([first.valid, second.valid]).toEqual([true, true])
    expect(third).toMatchObject({ valid: false, error: 'API_KEY_RATE_LIMITED' })
    expect((third as { retryAfter: number }).retryAfter).toBeGreaterThan(0)
    expect(neighbour.valid).toBe(true)
    expect(later.valid).toBe(true)
  })

  it('holds parallel requests to the limit too', async () => {
    // Arrange
    const { auth, issued } = await setUp({ rateLimit: { window: 60, max: 3 } })

    // Act
    const results = await Promise.all(
      Array.from({ length: 10 }, () => auth.api.verifyApiKey({ body: { key: issued.key } })),
    )

    // Assert
    expect(results.filter((result) => result.valid).length).toBeLessThanOrEqual(3)
  })

  it('refuses the key of a banned or deleted user', async () => {
    // Arrange
    const { auth, ada, issued } = await setUp()
    const context = await auth.$context

    // Act
    await context.store.update('user', [{ field: 'id', value: ada.id }], {
      banned: true,
      banExpires: new Date(Date.now() + 86_400_000),
    })
    const banned = await auth.api.verifyApiKey({ body: { key: issued.key } })
    await context.store.update('user', [{ field: 'id', value: ada.id }], {
      banExpires: new Date(Date.now() - 1000),
    })
    const lifted = await auth.api.verifyApiKey({ body: { key: issued.key } })
    await context.store.delete('user', [{ field: 'id', value: ada.id }])
    const gone = await auth.api.verifyApiKey({ body: { key: issued.key } })

    // Assert
    expect(banned).toEqual({ valid: false, error: 'INVALID_API_KEY' })
    expect(lifted.valid).toBe(true)
    expect(gone).toEqual({ valid: false, error: 'INVALID_API_KEY' })
  })

  it('lets the server issue keys without a limit or expiry only when allowed', async () => {
    // Arrange
    const { auth, ada } = await setUp()

    // Act
    const unlimited = (await auth.api.issueApiKey({
      body: { userId: ada.id, name: 'batch', rateLimit: null },
    })) as { apiKey: { rateLimit: unknown } }
    const forever = auth.api.issueApiKey({ body: { userId: ada.id, name: 'x', expiresIn: null } })
    const nobody = auth.api.issueApiKey({ body: { userId: 'missing', name: 'x' } })

    // Assert
    expect(unlimited.apiKey.rateLimit).toBeNull()
    await expect(forever).rejects.toMatchObject({ code: 'API_KEY_EXPIRY_NOT_ALLOWED' })
    await expect(nobody).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
