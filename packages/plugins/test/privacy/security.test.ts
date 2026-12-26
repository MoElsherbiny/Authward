import { afterEach, describe, expect, it, vi } from 'vitest'
import { admin } from '../../src/admin/plugin'
import { anonymous } from '../../src/anonymous/plugin'
import { auditLog } from '../../src/audit-log/plugin'
import { privacy } from '../../src/privacy/plugin'
import { username } from '../../src/username/plugin'
import { webhooks } from '../../src/webhooks/plugin'
import { Browser, PASSWORD, pluginAuth } from '../fixtures/harness'
import { CONSENTS, privacyAuth, rowsOf } from './fixture'

afterEach(() => vi.useRealTimers())

type Export = {
  user: Record<string, unknown>
  records: Record<string, Record<string, unknown>[]>
}

describe('privacy export and consent security', () => {
  it('strips admin metadata on exported auditEvent rows and omits webhookDelivery from export', async () => {
    // Arrange
    const { auth } = pluginAuth([
      auditLog(),
      admin(),
      webhooks({ resolveHost: null, fetch: async () => new Response() }),
      privacy({ consents: CONSENTS }),
    ])
    const boss = new Browser(auth, { 'x-real-ip': '10.1.2.3', 'user-agent': 'BossUA/2' })
    const bob = new Browser(auth, { 'x-real-ip': '203.0.113.8', 'user-agent': 'BobUA/1' })
    const bossUp = await boss.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Boss', email: 'boss@example.com', password: PASSWORD, consent: ['terms'] },
    })
    const bobUp = await bob.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Bob', email: 'bob@example.com', password: PASSWORD, consent: ['terms'] },
    })
    const { store } = await auth.$context
    await store.update('user', [{ field: 'id', value: bossUp.data.user.id }], { role: 'admin' })
    await boss.call('/admin/update-user', {
      body: { userId: bobUp.data.user.id, data: { name: 'Bobby' } },
    })
    const ep = await auth.api.createWebhookEndpoint({
      body: { url: 'https://hooks.example.com/hook', events: ['*'] },
    })
    await store.create('webhookDelivery', {
      endpointId: ep.endpoint.id,
      eventType: 'admin.user-updated',
      userId: bobUp.data.user.id,
      actorId: bossUp.data.user.id,
      payload: { data: { actorId: bossUp.data.user.id, ipAddress: '10.1.2.3' } },
      status: 'succeeded',
      attempts: 1,
    })

    // Act
    const exported = await bob.json<Export>('/privacy/export')

    // Assert
    expect(exported.status).toBe(200)
    expect(exported.data.records.webhookDelivery).toBeUndefined()
    const adminAudit = exported.data.records.auditEvent?.find(
      (row) => row.type === 'admin.user-updated',
    )
    expect(adminAudit).toBeDefined()
    expect(adminAudit?.actorId).toBeUndefined()
    expect(adminAudit?.sessionId).toBeUndefined()
    expect(adminAudit?.ipAddress).toBeUndefined()
    expect(adminAudit?.userAgent).toBeUndefined()
    expect(JSON.stringify(exported.data)).not.toContain('10.1.2.3')
    expect(JSON.stringify(exported.data)).not.toContain('BossUA/2')
  })

  it('blocks nested pendingConsent injection via admin create-user and update-user', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog(), admin(), privacy({ consents: CONSENTS })])
    const boss = new Browser(auth)
    const bossUp = await boss.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Boss', email: 'boss@example.com', password: PASSWORD, consent: ['terms'] },
    })
    const { store } = await auth.$context
    await store.update('user', [{ field: 'id', value: bossUp.data.user.id }], { role: 'admin' })
    const forged = {
      answers: [{ purpose: 'marketing', version: '1' }],
      ipAddress: '1.2.3.4',
      userAgent: 'Forged',
    }

    // Act
    const created = await boss.json<{ user: { id: string } }>('/admin/create-user', {
      body: {
        name: 'Vic',
        email: 'vic@example.com',
        password: PASSWORD,
        data: { pendingConsent: forged },
      },
    })
    await boss.call('/admin/update-user', {
      body: { userId: created.data.user.id, data: { name: 'Victor', pendingConsent: forged } },
    })
    const vic = new Browser(auth)
    await vic.call('/sign-in/email', { body: { email: 'vic@example.com', password: PASSWORD } })
    const summary = await vic.json<{ consents: { purpose: string; granted: boolean }[] }>(
      '/privacy/consents',
    )

    // Assert
    expect(auth.schema.user?.fields.pendingConsent?.input).toBe(false)
    expect(await rowsOf(auth, 'consent', created.data.user.id)).toEqual([])
    expect(summary.data.consents.find((c) => c.purpose === 'marketing')?.granted).toBe(false)
  })

  it('enforces required consents by default on username and anonymous sign-up', async () => {
    // Arrange
    const { auth } = pluginAuth([
      auditLog(),
      username(),
      anonymous(),
      privacy({ consents: CONSENTS }),
    ])

    // Act
    const noUserConsent = await new Browser(auth).json<{ code?: string }>('/sign-up/username', {
      body: { username: 'ada_1', email: 'ada@example.com', password: PASSWORD },
    })
    const okUserConsent = await new Browser(auth).json<{ user: { id: string } }>(
      '/sign-up/username',
      {
        body: {
          username: 'ada_1',
          email: 'ada@example.com',
          password: PASSWORD,
          consent: ['terms'],
        },
      },
    )
    const noAnonConsent = await new Browser(auth).json<{ code?: string }>('/sign-in/anonymous', {
      post: true,
    })
    const okAnonConsent = await new Browser(auth).json<{ user: { id: string } }>(
      '/sign-in/anonymous',
      { body: { consent: ['terms'] } },
    )

    // Assert
    expect(noUserConsent.data.code).toBe('CONSENT_REQUIRED')
    expect(okUserConsent.status).toBe(200)
    expect(
      (await rowsOf(auth, 'consent', okUserConsent.data.user.id)).map((r) => r.purpose),
    ).toEqual(['terms'])
    expect(noAnonConsent.data.code).toBe('CONSENT_REQUIRED')
    expect(okAnonConsent.status).toBe(200)
    expect(
      (await rowsOf(auth, 'consent', okAnonConsent.data.user.id)).map((r) => r.purpose),
    ).toEqual(['terms'])
  })

  it('keeps required consent across >500 updates and handles same-timestamp withdrawals deterministically', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-20T10:00:00.000Z'))
    const { auth, ada } = privacyAuth()
    const { browser, id } = await ada(['terms', 'marketing'])
    const { store } = await auth.$context
    for (let i = 0; i < 510; i++) {
      await store.create('consent', {
        userId: id,
        purpose: 'marketing',
        version: '1',
        granted: i % 2 === 0,
        createdAt: new Date(Date.now() + 1000 + i),
      })
    }

    // Act: toggle at exact same frozen timestamp
    await browser.call('/privacy/consent', { body: { purpose: 'marketing', granted: true } })
    const withdrawn = await browser.json<{
      consents: { purpose: string; granted: boolean; current: boolean }[]
      missing: string[]
    }>('/privacy/consent', { body: { purpose: 'marketing', granted: false } })

    // Assert
    expect(withdrawn.data.missing).toEqual([])
    expect(withdrawn.data.consents.find((c) => c.purpose === 'terms')?.current).toBe(true)
    expect(withdrawn.data.consents.find((c) => c.purpose === 'marketing')?.granted).toBe(false)
  })
})
