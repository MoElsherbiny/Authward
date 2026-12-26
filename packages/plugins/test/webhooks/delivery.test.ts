import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { verifyWebhook } from '../../src/index'
import { signedUp } from '../fixtures/harness'
import { webhookAuth } from '../fixtures/webhooks'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-22T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('webhook delivery', () => {
  it('sends a signed event that the receiver can verify', async () => {
    // Arrange
    const app = webhookAuth()
    const { secret, endpoint } = await app.endpoint({ events: ['user.created'] })

    // Act
    await signedUp(app.auth)
    await app.settle()

    // Assert
    expect(app.received).toHaveLength(1)
    const [request] = app.received
    if (!request) throw new Error('expected a delivery')
    const body = JSON.parse(request.body)
    expect(request.url).toBe('https://hooks.example.com/auth')
    expect(body).toMatchObject({ type: 'user.created', data: { userId: expect.any(String) } })
    expect(body.id).toBe(request.headers.get('webhook-id'))
    expect(await verifyWebhook(secret, request)).toBe(true)
    const [delivery] = await app.deliveries(endpoint.id)
    expect(delivery).toMatchObject({ status: 'succeeded', attempts: 1, lastStatus: 200 })
  })

  it('leaves out the IP address and user agent unless turned on', async () => {
    // Arrange
    const quiet = webhookAuth()
    const loud = webhookAuth({ includeClientInfo: true })
    await quiet.endpoint()
    await loud.endpoint()

    // Act
    await signedUp(quiet.auth, { 'user-agent': 'Chrome', 'x-real-ip': '203.0.113.9' })
    await signedUp(loud.auth, { 'user-agent': 'Chrome', 'x-real-ip': '203.0.113.9' })
    await Promise.all([quiet.settle(), loud.settle()])

    // Assert
    const quietData = JSON.parse(quiet.received[0]?.body ?? '{}').data
    const loudData = JSON.parse(loud.received[0]?.body ?? '{}').data
    expect(quietData).not.toHaveProperty('ipAddress')
    expect(quietData).not.toHaveProperty('userAgent')
    expect(loudData).toMatchObject({ ipAddress: '203.0.113.9', userAgent: 'Chrome' })
  })

  it('matches exact types, prefixes and every event, and skips disabled endpoints', async () => {
    // Arrange
    const app = webhookAuth()
    const exact = await app.endpoint({ events: ['session.revoked'] })
    const prefix = await app.endpoint({ events: ['user.*'] })
    const off = await app.endpoint({ events: ['*'] })
    await app.auth.api.updateWebhookEndpoint({ body: { id: off.endpoint.id, enabled: false } })

    // Act
    await app.emit('user.created')
    await app.emit('session.revoked')
    await app.emit('userx.created')
    await app.settle()

    // Assert
    expect((await app.deliveries(exact.endpoint.id)).map((d) => d.eventType)).toEqual([
      'session.revoked',
    ])
    expect((await app.deliveries(prefix.endpoint.id)).map((d) => d.eventType)).toEqual([
      'user.created',
    ])
    expect(await app.deliveries(off.endpoint.id)).toEqual([])
  })

  it("sends an organization's endpoint only that organization's events", async () => {
    // Arrange
    const app = webhookAuth()
    const acme = await app.endpoint({ organizationId: 'org-acme' })
    const globex = await app.endpoint({ organizationId: 'org-globex' })
    const appWide = await app.endpoint()

    // Act
    await app.emit('organization.member-added', { organizationId: 'org-acme' })
    await app.emit('user.created')
    await app.settle()

    // Assert
    expect(await app.deliveries(acme.endpoint.id, 'org-acme')).toHaveLength(1)
    expect(await app.deliveries(globex.endpoint.id, 'org-globex')).toHaveLength(0)
    expect(await app.deliveries(appWide.endpoint.id)).toHaveLength(2)
  })

  it('never slows sign-up down, even when the endpoint hangs or refuses', async () => {
    // Arrange
    const app = webhookAuth({ timeout: 100 })
    const events = ['user.created']
    await app.endpoint({ events })
    await app.endpoint({ events, url: 'https://other.example.com/hook' })
    app.answers.push('hang', 'throw')

    // Act
    const browser = await signedUp(app.auth)
    const session = await browser.json<{ user: { email: string } }>('/get-session')
    await app.settle()

    // Assert
    expect(session.data.user.email).toBe('ada@example.com')
    const kinds = []
    for (const item of await app.auth.api.listWebhookEndpoints({ query: {} }))
      kinds.push((await app.deliveries(item.id))[0]?.lastError)
    expect(kinds.sort()).toEqual(['network', 'timeout'])
  })

  it('stores only the status code, never what the receiver answered', async () => {
    // Arrange
    const app = webhookAuth()
    const { endpoint } = await app.endpoint()
    app.answers.push(500)

    // Act
    await app.emit('user.created')
    await app.settle()

    // Assert
    const [delivery] = await app.deliveries(endpoint.id)
    expect(delivery).toMatchObject({ status: 'pending', lastStatus: 500, lastError: 'status' })
    expect(JSON.stringify(delivery)).not.toContain('receiver body')
  })

  it('refuses redirects, so a public URL cannot bounce the request to a private one', async () => {
    // Arrange
    const app = webhookAuth()
    const { endpoint } = await app.endpoint()
    app.answers.push(302)

    // Act
    await app.emit('user.created')
    await app.settle()

    // Assert
    expect((await app.deliveries(endpoint.id))[0]).toMatchObject({ lastError: 'redirect' })
  })
})
