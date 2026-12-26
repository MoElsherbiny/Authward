import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifyWebhook, webhooks } from '../../src/index'
import { Browser, pluginAuth } from '../fixtures/harness'
import { webhookAuth } from '../fixtures/webhooks'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('webhook endpoints', () => {
  it.each([
    'http://hooks.example.com/auth',
    'https://127.0.0.1/hook',
    'https://[::1]/hook',
    'https://10.0.0.5/hook',
    'https://localhost/hook',
    'https://metadata.google.internal/hook',
    'https://user:pass@hooks.example.com/hook',
    'https://hooks.example.com:8443/hook',
    'http://localhost:3000/hook',
  ])('refuses %s', async (url) => {
    // Arrange
    const app = webhookAuth()

    // Act
    const attempt = app.endpoint({ url })

    // Assert
    await expect(attempt).rejects.toMatchObject({ code: 'WEBHOOK_URL_NOT_ALLOWED' })
  })

  it('allows localhost only when turned on, and only listed hosts when given', async () => {
    // Arrange
    const dev = webhookAuth({ allowLocalhost: true })
    const listed = webhookAuth({ allowedHosts: ['example.com'] })

    // Act
    const local = await dev.endpoint({ url: 'http://localhost:3000/hook' })
    const sub = await listed.endpoint({ url: 'https://hooks.example.com/hook' })
    const other = listed.endpoint({ url: 'https://hooks.example.org/hook' })

    // Assert
    expect(local.endpoint.url).toBe('http://localhost:3000/hook')
    expect(sub.endpoint.url).toBe('https://hooks.example.com/hook')
    await expect(other).rejects.toMatchObject({ code: 'WEBHOOK_URL_NOT_ALLOWED' })
  })

  it('refuses bad event lists and endpoints past the limit', async () => {
    // Arrange
    const app = webhookAuth({ maximumEndpoints: 1 })
    await app.endpoint()

    // Act
    const tooMany = await app.endpoint().catch((error: unknown) => error)
    const badEvent = await app
      .endpoint({ events: ['User Created'], organizationId: 'org-1' })
      .catch((error: unknown) => error)
    const none = await app
      .endpoint({ events: [], organizationId: 'org-1' })
      .catch((error: unknown) => error)
    const otherScope = await app.endpoint({ organizationId: 'org-1' })

    // Assert
    expect(tooMany).toMatchObject({ code: 'WEBHOOK_LIMIT_REACHED' })
    expect(badEvent).toMatchObject({ code: 'WEBHOOK_INVALID_EVENTS' })
    expect(none).toMatchObject({ code: 'WEBHOOK_INVALID_EVENTS' })
    expect(otherScope.endpoint.organizationId).toBe('org-1')
  })

  it('shows the secret once and stores it encrypted', async () => {
    // Arrange
    const app = webhookAuth()

    // Act
    const { secret, endpoint } = await app.endpoint()
    const listed = await app.auth.api.listWebhookEndpoints({ query: {} })
    const context = await app.auth.$context
    const row = await context.store.findOne<Record<string, unknown>>('webhookEndpoint', [
      { field: 'id', value: endpoint.id },
    ])

    // Assert
    expect(JSON.stringify(listed)).not.toContain(secret)
    expect(listed[0]?.secretStart).toBe(secret.slice(0, 12))
    expect(String(row?.secret)).not.toContain(secret.slice(6))
  })

  it("never reaches another organization's endpoint or deliveries by id", async () => {
    // Arrange
    const app = webhookAuth()
    const acme = await app.endpoint({ organizationId: 'org-acme' })
    await app.emit('user.updated', { organizationId: 'org-acme' })
    await app.settle()
    const [delivery] = await app.deliveries(acme.endpoint.id, 'org-acme')
    const id = acme.endpoint.id
    const api = app.auth.api

    // Act
    const results = await Promise.allSettled([
      api.updateWebhookEndpoint({ body: { id, organizationId: 'org-globex', enabled: false } }),
      api.deleteWebhookEndpoint({ body: { id } }),
      api.rotateWebhookSecret({ body: { id, organizationId: 'org-globex' } }),
      api.listWebhookDeliveries({ query: { endpointId: id, organizationId: 'org-globex' } }),
      api.replayWebhookDelivery({ body: { id: delivery?.id ?? '' } }),
    ])

    // Assert
    for (const result of results)
      expect(result).toMatchObject({ status: 'rejected', reason: { code: 'WEBHOOK_NOT_FOUND' } })
    expect(
      (await api.listWebhookEndpoints({ query: { organizationId: 'org-acme' } }))[0]?.enabled,
    ).toBe(true)
  })

  it('keeps the old secret signing for a day after a rotation', async () => {
    // Arrange
    const app = webhookAuth()
    const first = await app.endpoint()
    const rotated = await app.auth.api.rotateWebhookSecret({ body: { id: first.endpoint.id } })

    // Act
    await app.emit('user.created')
    await app.settle()
    vi.advanceTimersByTime(86_400_001)
    await app.emit('user.updated')
    await app.settle()

    // Assert
    const [during, after] = app.received
    if (!during || !after) throw new Error('expected two deliveries')
    const then = { now: Date.now() - 86_400_001 }
    expect(await verifyWebhook(first.secret, during, then)).toBe(true)
    expect(await verifyWebhook(rotated.secret, during, then)).toBe(true)
    expect(await verifyWebhook(first.secret, after)).toBe(false)
    expect(await verifyWebhook(rotated.secret, after)).toBe(true)
  })

  it('updates and deletes endpoints, and keeps every route off HTTP', async () => {
    // Arrange
    const app = webhookAuth()
    const { endpoint } = await app.endpoint()

    // Act
    const updated = await app.auth.api.updateWebhookEndpoint({
      body: { id: endpoint.id, events: ['user.*', 'user.*'], description: 'CRM sync' },
    })
    const overHttp = await new Browser(app.auth).call('/webhooks/endpoints')
    await app.emit('user.created')
    await app.settle()
    await app.auth.api.deleteWebhookEndpoint({ body: { id: endpoint.id } })
    const context = await app.auth.$context
    const left = await context.store.count('webhookDelivery')

    // Assert
    expect(updated).toMatchObject({ events: ['user.*'], description: 'CRM sync' })
    expect(overHttp.status).toBe(404)
    expect(await app.auth.api.listWebhookEndpoints({ query: {} })).toEqual([])
    expect(left).toBe(0)
  })

  it.each([
    [{ maximumEndpoints: 0 }],
    [{ retrySchedule: [0] }],
    [{ timeout: 50 }],
    [{ allowedHosts: ['not a host'] }],
    [{ retentionDays: 0 }],
  ])('refuses the option %j', async (options) => {
    // Arrange
    const make = () => pluginAuth([webhooks(options)])

    // Act and Assert
    expect(make).toThrow(/webhooks:/)
  })
})
