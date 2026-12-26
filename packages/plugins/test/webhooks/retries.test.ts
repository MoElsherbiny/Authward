import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { webhookAuth } from '../fixtures/webhooks'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('webhook retries', () => {
  it('waits for each step of the schedule before trying again, then gives up as dead', async () => {
    // Arrange
    const app = webhookAuth({ retrySchedule: [30, 120] })
    const { endpoint } = await app.endpoint()
    app.answers.push(503, 503, 503)
    await app.emit('user.created')
    await app.settle()

    // Act
    const early = await app.auth.api.processWebhookDeliveries({ body: {} })
    vi.advanceTimersByTime(30_000)
    const second = await app.auth.api.processWebhookDeliveries({ body: {} })
    const [afterSecond] = await app.deliveries(endpoint.id)
    vi.advanceTimersByTime(120_000)
    const third = await app.auth.api.processWebhookDeliveries({ body: {} })

    // Assert
    expect([early.attempted, second.attempted, third.attempted]).toEqual([0, 1, 1])
    expect(afterSecond?.nextAttemptAt).toEqual(new Date('2026-12-22T10:02:30Z'))
    const [dead] = await app.deliveries(endpoint.id)
    expect(dead).toMatchObject({ status: 'dead', attempts: 3, nextAttemptAt: null })
    expect(app.received).toHaveLength(3)
    expect(new Set(app.received.map((r) => r.headers.get('webhook-id'))).size).toBe(1)
  })

  it('succeeds on a retry once the endpoint is back', async () => {
    // Arrange
    const app = webhookAuth()
    const { endpoint } = await app.endpoint()
    app.answers.push('throw')
    await app.emit('user.created')
    await app.settle()
    vi.advanceTimersByTime(30_000)

    // Act
    await app.auth.api.processWebhookDeliveries({ body: {} })

    // Assert
    expect((await app.deliveries(endpoint.id))[0]).toMatchObject({
      status: 'succeeded',
      attempts: 2,
    })
  })

  it('replays a dead delivery with the same id, so receivers can skip ones they handled', async () => {
    // Arrange
    const app = webhookAuth({ retrySchedule: [30] })
    const { endpoint } = await app.endpoint()
    app.answers.push(500, 500)
    await app.emit('user.created')
    await app.settle()
    vi.advanceTimersByTime(30_000)
    await app.auth.api.processWebhookDeliveries({ body: {} })
    const [dead] = await app.deliveries(endpoint.id, undefined)

    // Act
    const replayed = await app.auth.api.replayWebhookDelivery({ body: { id: dead?.id ?? '' } })
    await app.settle()

    // Assert
    expect(dead?.status).toBe('dead')
    expect(replayed).toMatchObject({ status: 'pending', attempts: 0 })
    expect((await app.deliveries(endpoint.id))[0]).toMatchObject({
      status: 'succeeded',
      attempts: 1,
    })
    expect(app.received.at(-1)?.headers.get('webhook-id')).toBe(dead?.id)
  })

  it('sends a due delivery once, even when two workers run at the same moment', async () => {
    // Arrange
    const app = webhookAuth()
    await app.endpoint()
    app.answers.push(500)
    await app.emit('user.created')
    await app.settle()
    vi.advanceTimersByTime(30_000)

    // Act
    const runs = await Promise.all([
      app.auth.api.processWebhookDeliveries({ body: {} }),
      app.auth.api.processWebhookDeliveries({ body: {} }),
    ])

    // Assert
    expect(runs.map((run) => run.attempted).reduce((a, b) => a + b)).toBeGreaterThanOrEqual(1)
    expect(app.received).toHaveLength(2)
  })

  it('marks a delivery dead when its endpoint was turned off before the retry', async () => {
    // Arrange
    const app = webhookAuth()
    const { endpoint } = await app.endpoint()
    app.answers.push(500)
    await app.emit('user.created')
    await app.settle()
    await app.auth.api.updateWebhookEndpoint({ body: { id: endpoint.id, enabled: false } })
    vi.advanceTimersByTime(30_000)

    // Act
    await app.auth.api.processWebhookDeliveries({ body: {} })

    // Assert
    expect((await app.deliveries(endpoint.id))[0]).toMatchObject({
      status: 'dead',
      lastError: 'disabled',
    })
    expect(app.received).toHaveLength(1)
  })

  it('deletes finished deliveries after the retention period', async () => {
    // Arrange
    const app = webhookAuth({ retentionDays: 1 })
    const { endpoint } = await app.endpoint()
    await app.emit('user.created')
    await app.settle()
    vi.advanceTimersByTime(2 * 86_400_000)

    // Act
    await app.auth.api.processWebhookDeliveries({ body: {} })

    // Assert
    expect(await app.deliveries(endpoint.id)).toEqual([])
  })

  it('refuses a host that points at a private address, and retries a failed lookup', async () => {
    // Arrange
    const internal = webhookAuth({ resolveHost: async () => ['169.254.169.254'] })
    const flaky = webhookAuth({
      resolveHost: async () => {
        throw new Error('DNS down')
      },
    })
    const first = await internal.endpoint()
    const second = await flaky.endpoint()

    // Act
    await internal.emit('user.created')
    await flaky.emit('user.created')
    await internal.settle()
    await flaky.settle()

    // Assert
    expect(internal.received).toHaveLength(0)
    expect(flaky.received).toHaveLength(0)
    const [blocked] = await internal.deliveries(first.endpoint.id)
    const [waiting] = await flaky.deliveries(second.endpoint.id)
    expect(blocked).toMatchObject({ status: 'dead', lastError: 'blocked' })
    expect(waiting).toMatchObject({ status: 'pending', lastError: 'dns' })
  })
})
