import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { webhookAuth } from '../fixtures/webhooks'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

const EVENTS = ['user.created', 'organization.*']

describe('webhooks with many organizations', () => {
  it('reaches an endpoint however many other organizations have some', {
    timeout: 60_000,
  }, async () => {
    // Arrange
    const app = webhookAuth()
    const { store } = await app.auth.$context
    for (let index = 0; index < 1100; index++)
      await store.create('webhookEndpoint', {
        organizationId: `org-${index}`,
        url: 'https://hooks.example.com/other',
        events: ['*'],
        enabled: true,
        secret: 'sealed',
        secretStart: 'whsec_',
      })
    const late = await app.endpoint({ organizationId: 'org-late', events: EVENTS })
    const appWide = await app.endpoint({ events: EVENTS })

    // Act
    await app.emit('organization.member-added', { organizationId: 'org-late' })
    await app.settle()

    // Assert
    expect(await app.deliveries(late.endpoint.id, 'org-late')).toHaveLength(1)
    expect(await app.deliveries(appWide.endpoint.id)).toHaveLength(1)
    expect(app.received).toHaveLength(2)
    expect(await app.auth.api.listWebhookEndpoints({ query: {} })).toHaveLength(1)
  })
})

describe('webhooks without a cron job', () => {
  it('sends a due retry and deletes old deliveries along with the next event', async () => {
    // Arrange
    const app = webhookAuth({ retentionDays: 1 })
    const { endpoint } = await app.endpoint({ events: EVENTS })
    app.answers.push(503)
    await app.emit('user.created')
    await app.settle()
    vi.advanceTimersByTime(31_000)

    // Act
    await app.emit('sign-in.failed')
    await app.settle()
    const retried = await app.deliveries(endpoint.id)
    vi.advanceTimersByTime(2 * 86_400_000)
    await app.emit('sign-in.failed')
    await app.settle()

    // Assert
    expect(retried).toMatchObject([{ status: 'succeeded', attempts: 2 }])
    expect(await app.deliveries(endpoint.id)).toEqual([])
  })
})

describe('webhook endpoints that fail or change', () => {
  it('turns an endpoint off after too many dead deliveries in a row, and says so', async () => {
    // Arrange
    const app = webhookAuth({ retrySchedule: [], disableAfter: 2 })
    const { endpoint } = await app.endpoint({ events: EVENTS })
    const emit = async (...answers: number[]) => {
      app.answers.push(...answers)
      await app.emit('user.created')
      await app.settle()
    }

    // Act
    await emit(500)
    await emit(200)
    await emit(500)
    const [stillOn] = await app.auth.api.listWebhookEndpoints({ query: {} })
    await emit(500)
    const [off] = await app.auth.api.listWebhookEndpoints({ query: {} })
    const body = { id: endpoint.id, enabled: true }
    const on = await app.auth.api.updateWebhookEndpoint({ body })

    // Assert
    expect(stillOn?.enabled).toBe(true)
    expect(off).toMatchObject({ enabled: false, disabledReason: 'failing' })
    expect(app.events.map((event) => event.type)).toContain('webhook.endpoint-disabled')
    expect(on).toMatchObject({ enabled: true, disabledReason: null })
  })

  it('records who changed an endpoint, without its secret or full address', async () => {
    // Arrange
    const app = webhookAuth()
    const actorId = 'admin-1'
    const organizationId = 'org-acme'

    // Act
    const { endpoint } = await app.auth.api.createWebhookEndpoint({
      body: { url: 'https://hooks.example.com/t0ken', events: ['*'], organizationId, actorId },
    })
    const body = { id: endpoint.id, organizationId, actorId }
    await app.auth.api.updateWebhookEndpoint({ body: { ...body, description: 'CRM' } })
    await app.auth.api.rotateWebhookSecret({ body })
    await app.auth.api.deleteWebhookEndpoint({ body })

    // Assert
    expect(app.events.map((event) => event.type)).toEqual([
      'webhook.endpoint-created',
      'webhook.endpoint-updated',
      'webhook.secret-rotated',
      'webhook.endpoint-deleted',
    ])
    for (const event of app.events)
      expect(event).toMatchObject({
        actorId,
        detail: { endpointId: endpoint.id, organizationId, host: 'hooks.example.com' },
      })
    expect(app.events[1]?.detail?.changed).toEqual(['description'])
    expect(JSON.stringify(app.events)).not.toMatch(/t0ken|whsec/)
  })

  it('refuses to replay a delivery while it is being sent', async () => {
    // Arrange
    const app = webhookAuth({ timeout: 200 })
    const { endpoint } = await app.endpoint({ events: EVENTS })
    app.answers.push('hang')
    await app.emit('user.created')
    await vi.waitFor(() => expect(app.received).toHaveLength(1))
    const [delivery] = await app.deliveries(endpoint.id)

    // Act
    const replay = app.auth.api.replayWebhookDelivery({ body: { id: delivery?.id ?? '' } })

    // Assert
    await expect(replay).rejects.toMatchObject({ code: 'WEBHOOK_DELIVERY_IN_PROGRESS' })
    await app.settle()
    expect(app.received).toHaveLength(1)
  })
})
