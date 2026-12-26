import { emitEvent } from '@authward/core'
import { memoryStorage } from '@authward/memory'
import {
  admin,
  adminAccessControl,
  adminUserRole,
  apiKey,
  auditLog,
  organization,
  plainUserRole,
  sso,
  webhooks,
} from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { setup, tokenIn } from './fixtures'

const support = adminAccessControl.newRole({ user: ['list', 'get', 'ban'], session: ['list'] })
const PAGES = ['/organizations', '/connections', '/api-keys', '/webhooks', '/audit-log']

/** `setup` takes a plain list of plugins, so the types don't know which endpoints they add. */
interface WebhookApi {
  createWebhookEndpoint(input: { readonly body: Record<string, unknown> }): Promise<unknown>
}

/** Every plugin with a page, a receiver that fails while `answer.status` says so, no step-up. */
async function world(role = 'admin', extra: Parameters<typeof setup>[2] = {}) {
  const answer = { status: 500 }
  const fetch = async () => new Response(null, { status: answer.status })
  const app = setup(
    { stepUpWithin: false },
    [
      admin({ roles: { admin: adminUserRole, user: plainUserRole, support } }),
      auditLog(),
      organization(),
      sso(),
      apiKey(),
      webhooks({ fetch, resolveHost: null, retrySchedule: [] }),
    ],
    extra,
  )
  const boss = await app.person('Boss', role)
  const context = await app.auth.$context
  const { store } = context
  await store.create('organization', { id: 'org-1', name: 'Globex', slug: 'globex' })
  await store.create('ssoConnection', {
    organizationId: 'org-1',
    providerId: 'p1',
    name: 'Okta',
    issuer: 'https://globex.okta.example',
    clientId: 'c',
    clientSecret: 'sealed-secret',
    scopes: [],
    trustUnverifiedEmail: false,
    roleMapping: {},
    enabled: true,
  })
  await (app.auth.api as unknown as WebhookApi).createWebhookEndpoint({
    body: {
      url: 'https://hooks.example.com/s3cret',
      events: ['user.updated'],
      organizationId: 'org-1',
    },
  })
  await emitEvent(
    { context },
    { type: 'user.updated', userId: boss.id, detail: { organizationId: 'org-1' } },
  )
  const delivered = (status: string) =>
    store.count('webhookDelivery', [{ field: 'status', value: status }])
  const token = tokenIn((await boss.browser.page()).html)
  return { ...app, boss, store, answer, delivered, token }
}

describe('a limited role', () => {
  it('sees only the pages its permissions cover, by tab and by address', async () => {
    // Arrange
    const { boss } = await world('support')

    // Act
    const home = await boss.browser.page()
    const pages = await Promise.all(PAGES.map((path) => boss.browser.page(path)))
    const file = await boss.browser.page('/audit-log/export')
    const sessions = await boss.browser.page('/sessions')
    const user = await boss.browser.page(`/users/${boss.id}`)

    // Assert
    for (const path of PAGES) expect(home.html).not.toContain(`href="/auth-admin${path}">`)
    expect(home.html).not.toContain('Recent activity')
    for (const { html } of pages) {
      expect(html).toContain('Your role cannot see this list.')
      expect(html).not.toMatch(/Globex|hooks\.example|okta|user\.created/)
    }
    expect(file.html).not.toContain('user.created')
    expect(sessions.html).toContain('boss@example.com')
    expect(user.html).toContain('actions/ban')
    expect(user.html).not.toMatch(/actions\/(set-role|revoke-session)/)
  })

  it('cannot verify the log or replay a delivery', async () => {
    // Arrange
    const { boss, token, store, delivered } = await world('support')
    await expect.poll(() => delivered('dead')).toBe(1)
    const row = await store.findOne<{ id: string }>('webhookDelivery', [])

    // Act
    const verify = await boss.browser.form('/actions/verify-log', { token })
    const replay = await boss.browser.form('/actions/replay-delivery', {
      token,
      deliveryId: row?.id ?? '',
    })

    // Assert
    for (const response of [verify, replay])
      expect(response.headers.get('location')).toContain('error=ADMIN_PERMISSION_DENIED')
    expect(await delivered('dead')).toBe(1)
  })
})

describe('operations', () => {
  it('shows connections and deliveries without secrets, and sends one again', async () => {
    // Arrange
    const { boss, token, store, answer, delivered } = await world()
    await expect.poll(() => delivered('dead')).toBe(1)

    // Act
    const connections = await boss.browser.page('/connections')
    const before = await boss.browser.page('/webhooks?status=dead')
    const deliveryId = /name="deliveryId" value="([^"]+)"/.exec(before.html)?.[1] ?? ''
    answer.status = 200
    const replay = await boss.browser.form('/actions/replay-delivery', { token, deliveryId })

    // Assert
    expect(connections.html).toMatch(/Globex[\s\S]*Okta[\s\S]*globex\.okta\.example/)
    expect(connections.html).not.toContain('sealed-secret')
    expect(before.html).toContain('hooks.example.com')
    expect(before.html).not.toContain('s3cret')
    expect(replay.headers.get('location')).toBe('/auth-admin/webhooks?done=replayed')
    await expect.poll(() => delivered('succeeded')).toBe(1)
    expect(
      await store.count('auditEvent', [
        { field: 'type', value: 'webhook.delivery-replayed' },
        { field: 'actorId', value: boss.id },
      ]),
    ).toBe(1)
  })

  it('verifies the audit log and downloads all of it', async () => {
    // Arrange
    const { boss, token, store } = await world()

    // Act
    const good = await boss.browser.form('/actions/verify-log', { token })
    const file = await boss.browser.form('/actions/export-audit-log', { token, type: 'user.*' })
    const csv = await file.text()
    await store.updateMany('auditEvent', [{ field: 'type', value: 'user.updated' }], {
      type: 'user.created',
    })
    const bad = await boss.browser.form('/actions/verify-log', { token })

    // Assert
    expect(good.headers.get('location')).toBe('/auth-admin/audit-log?done=log-valid')
    expect(bad.headers.get('location')).toBe('/auth-admin/audit-log?error=AUDIT_LOG_INVALID')
    expect(file.headers.get('content-disposition')).toMatch(/^attachment/)
    expect(csv).toMatch(/^id,createdAt,type/)
    expect(csv).toContain('user.updated')
    expect(csv).not.toContain('webhook.')
    const exports = [{ field: 'type', value: 'audit-log.exported' }]
    expect(await store.count('auditEvent', exports)).toBe(1)
  })

  it('says that sessions in secondary storage can’t be listed, instead of showing none', async () => {
    // Arrange
    const { boss } = await world('admin', { secondaryStorage: memoryStorage() })

    // Act
    const sessions = await boss.browser.page('/sessions')
    const home = await boss.browser.page()
    const user = await boss.browser.page(`/users/${boss.id}`)

    // Assert
    expect(sessions.html).toContain('kept in secondary storage')
    expect(sessions.html).not.toContain('Nobody is signed in')
    expect(home.html).toMatch(/Active sessions<\/div><div class="value">—/)
    expect(user.html).toContain('actions/revoke-session"')
  })
})
