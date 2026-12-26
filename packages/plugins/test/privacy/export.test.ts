import { afterEach, describe, expect, it, vi } from 'vitest'
import { privacyAuth } from './fixture'

type Export = {
  user: Record<string, unknown>
  records: Record<string, Record<string, unknown>[]>
}

describe('privacy export', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns everything stored about the user, without secrets', async () => {
    // Arrange
    const { auth, ada } = privacyAuth()
    const { browser, id } = await ada(['terms', 'marketing'])

    // Act
    const response = await browser.json<Export>('/privacy/export')
    const text = JSON.stringify(response.data)

    // Assert
    expect(response.status).toBe(200)
    expect(response.data.user).toMatchObject({ id, email: 'ada@example.com', name: 'Ada' })
    const models = Object.keys(response.data.records).sort()
    expect(models).toEqual(['account', 'apiKey', 'auditEvent', 'consent', 'session'])
    expect(response.data.records.consent).toHaveLength(2)
    expect(text).not.toMatch(/passwordHash|keyHash|tokenHash|pendingConsent|"hash"|piiDigest/)
    expect(text).not.toContain('scrypt')
    const server = await auth.api.exportUserData({ body: { userId: id } })
    expect(Object.keys(server.records).sort()).toEqual(models)
  })

  it('leaves an audit event, whoever asked', async () => {
    // Arrange
    const { auth, ada, events } = privacyAuth()
    const { browser, id } = await ada()

    // Act
    await browser.call('/privacy/export')
    await auth.api.exportUserData({ body: { userId: id, actorId: 'support-1' } })

    // Assert
    expect(events.filter((event) => event.type === 'user.data-exported')).toMatchObject([
      { userId: id, detail: { by: 'user' } },
      { userId: id, actorId: 'support-1', detail: { by: 'server' } },
    ])
  })

  it('needs a recent sign-in', async () => {
    // Arrange
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { ada } = privacyAuth()
    const { browser } = await ada()
    vi.advanceTimersByTime(2 * 86_400_000)

    // Act
    const response = await browser.json<{ code: string }>('/privacy/export')

    // Assert
    expect(response.status).toBe(403)
    expect(response.data.code).toBe('SESSION_NOT_FRESH')
  })

  it('is not served over HTTP for other users', async () => {
    // Arrange
    const { auth, ada } = privacyAuth()
    const { browser, id } = await ada()

    // Act
    const response = await browser.call('/privacy/export-user', { body: { userId: id } })
    const erase = await browser.call('/privacy/erase-user', { body: { userId: id } })

    // Assert
    expect(response.status).toBe(404)
    expect(erase.status).toBe(404)
    await expect(auth.api.exportUserData({ body: { userId: 'nobody' } })).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
    })
  })
})
