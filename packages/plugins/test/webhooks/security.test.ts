import { emitEvent, toPublicRecord } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { webhookAuth } from '../fixtures/webhooks'

describe('webhooks security hardening', () => {
  it('hides webhookEndpoint secrets from toPublicRecord and excludes webhookDelivery.userId from export', async () => {
    // Arrange
    const app = webhookAuth()
    const { endpoint } = await app.endpoint()
    const context = await app.auth.$context
    const row = await context.store.findOne<Record<string, unknown>>('webhookEndpoint', [
      { field: 'id', value: endpoint.id },
    ])
    const model = context.schema.webhookEndpoint
    if (!row || !model) throw new Error('expected webhookEndpoint row and schema')

    // Act
    const pub = toPublicRecord(model, row)

    // Assert
    expect(model.fields.secret?.returned).toBe(false)
    expect(model.fields.previousSecret?.returned).toBe(false)
    expect(pub.secret).toBeUndefined()
    expect(pub.previousSecret).toBeUndefined()
    expect(context.schema.webhookDelivery?.fields.userId?.personal?.exported).toBe(false)
  })

  it('redacts emails and secrets in event.detail before storing or delivering webhooks', async () => {
    // Arrange
    const app = webhookAuth()
    await app.endpoint()

    // Act
    await app.emit('email.changed', {
      newEmail: 'secret.user@example.com',
      token: 'tok-live-secret',
    })
    await app.settle()

    // Assert
    const body = app.received[0]?.body ?? ''
    expect(body).not.toContain('secret.user@example.com')
    expect(body).not.toContain('tok-live-secret')
    expect(body).toContain('s***@example.com')
    expect(body).toContain('[REDACTED]')
  })

  it('scrubs client PII and sessionId from user.deleted and user.erased webhooks even with includeClientInfo', async () => {
    // Arrange
    const app = webhookAuth({ includeClientInfo: true })
    await app.endpoint()
    const context = await app.auth.$context

    // Act
    await emitEvent(
      { context },
      {
        type: 'user.deleted',
        userId: 'u-erased',
        sessionId: 'sess-secret',
        ipAddress: '203.0.113.99',
        userAgent: 'SecretBrowser/1',
        detail: { email: 'gone@example.com' },
      },
    )
    await emitEvent(
      { context },
      {
        type: 'user.erased',
        userId: 'u-erased',
        sessionId: 'sess-secret',
        ipAddress: '203.0.113.99',
        userAgent: 'SecretBrowser/1',
        detail: { mode: 'delete' },
      },
    )
    await app.settle()

    // Assert
    expect(app.received).toHaveLength(2)
    for (const req of app.received) {
      const parsed = JSON.parse(req.body) as { data: Record<string, unknown> }
      expect(parsed.data.sessionId).toBeNull()
      expect(parsed.data).not.toHaveProperty('ipAddress')
      expect(parsed.data).not.toHaveProperty('userAgent')
      expect(req.body).not.toContain('203.0.113.99')
      expect(req.body).not.toContain('SecretBrowser/1')
      expect(req.body).not.toContain('gone@example.com')
    }
  })

  it('strips platform-admin metadata on admin.* events delivered to organization webhooks', async () => {
    // Arrange
    const app = webhookAuth({ includeClientInfo: true })
    await app.endpoint({ url: 'https://app.example.com/hook', events: ['admin.*'] })
    await app.endpoint({
      url: 'https://org.example.com/hook',
      organizationId: 'org-acme',
      events: ['admin.*'],
    })
    const context = await app.auth.$context

    // Act
    await emitEvent(
      { context },
      {
        type: 'admin.api-key-revoked',
        userId: 'u-1',
        actorId: 'platform-admin-1',
        sessionId: 'admin-sess-1',
        ipAddress: '10.0.0.5',
        userAgent: 'AdminConsole/1',
        detail: { organizationId: 'org-acme' },
      },
    )
    await app.settle()

    // Assert
    const appReq = app.received.find((r) => r.url === 'https://app.example.com/hook')
    const orgReq = app.received.find((r) => r.url === 'https://org.example.com/hook')
    expect(appReq).toBeDefined()
    expect(orgReq).toBeDefined()
    const appData = (JSON.parse(appReq?.body ?? '{}') as { data: Record<string, unknown> }).data
    const orgData = (JSON.parse(orgReq?.body ?? '{}') as { data: Record<string, unknown> }).data
    expect(appData).toMatchObject({
      actorId: 'platform-admin-1',
      sessionId: 'admin-sess-1',
      ipAddress: '10.0.0.5',
      userAgent: 'AdminConsole/1',
    })
    expect(orgData.actorId).toBeNull()
    expect(orgData.sessionId).toBeNull()
    expect(orgData).not.toHaveProperty('ipAddress')
    expect(orgData).not.toHaveProperty('userAgent')
  })
})
