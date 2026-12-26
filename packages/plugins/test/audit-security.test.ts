import { emitEvent } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { admin } from '../src/admin/plugin'
import { eraseAuditUser } from '../src/audit-log/erase'
import { auditLog } from '../src/audit-log/plugin'
import type { AuditPage } from '../src/audit-log/types'
import { Browser, PASSWORD, pluginAuth, proveSession } from './fixtures/harness'

describe('audit log security', () => {
  it('blocks GET /audit-log/list while impersonating', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog(), admin()])
    const boss = new Browser(auth, { 'x-real-ip': '10.0.0.1' })
    const bob = new Browser(auth, { 'x-real-ip': '10.0.0.2' })
    const bossUp = await boss.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Boss', email: 'boss@example.com', password: PASSWORD },
    })
    const bobUp = await bob.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Bob', email: 'bob@example.com', password: PASSWORD },
    })
    const { store } = await auth.$context
    await store.update('user', [{ field: 'id', value: bossUp.data.user.id }], { role: 'admin' })
    await proveSession(auth, boss)
    await boss.call('/admin/impersonate-user', { body: { userId: bobUp.data.user.id } })

    // Act
    const listed = await boss.json<{ code?: string }>('/audit-log/list')

    // Assert
    expect(listed.status).toBe(403)
    expect(listed.data.code).toBe('IMPERSONATION_FORBIDDEN')
  })

  it('strips admin actorId, sessionId, ipAddress and userAgent from user /audit-log/list', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog(), admin()])
    const boss = new Browser(auth, { 'x-real-ip': '10.9.8.7', 'user-agent': 'BossAgent/9' })
    const bob = new Browser(auth, { 'x-real-ip': '203.0.113.4', 'user-agent': 'BobAgent/1' })
    const bossUp = await boss.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Boss', email: 'boss@example.com', password: PASSWORD },
    })
    const bobUp = await bob.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Bob', email: 'bob@example.com', password: PASSWORD },
    })
    const { store } = await auth.$context
    await store.update('user', [{ field: 'id', value: bossUp.data.user.id }], { role: 'admin' })
    await boss.call('/admin/update-user', {
      body: { userId: bobUp.data.user.id, data: { name: 'Robert' } },
    })

    // Act
    const page = await bob.json<AuditPage>('/audit-log/list')
    const serverPage = await auth.api.queryAuditEvents({
      query: { userId: bobUp.data.user.id },
    })

    // Assert
    const adminRow = page.data.events.find((e) => e.type === 'admin.user-updated')
    const selfRow = page.data.events.find((e) => e.type === 'user.created')
    expect(adminRow).toMatchObject({
      actorId: null,
      sessionId: null,
      ipAddress: null,
      userAgent: null,
    })
    expect(selfRow).toMatchObject({ ipAddress: '203.0.113.4', userAgent: 'BobAgent/1' })
    const serverAdminRow = serverPage.events.find((e) => e.type === 'admin.user-updated')
    expect(serverAdminRow).toMatchObject({
      actorId: bossUp.data.user.id,
      ipAddress: '10.9.8.7',
      userAgent: 'BossAgent/9',
    })
  })

  it('preserves hash-chain integrity when userId and actorId are erased concurrently on the same row', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    const context = await auth.$context
    await emitEvent(
      { context },
      {
        type: 'admin.user-updated',
        userId: 'target-user',
        actorId: 'admin-actor',
        ipAddress: '10.0.0.1',
        userAgent: 'AdminUA',
      },
    )

    // Act
    await Promise.all([
      eraseAuditUser(context, 'target-user'),
      eraseAuditUser(context, 'admin-actor'),
    ])
    const verified = await auth.api.verifyAuditLog({ query: {} })
    const [row] = await context.store.findMany<Record<string, unknown>>('auditEvent', {})

    // Assert
    expect(verified).toMatchObject({ valid: true, problems: [], erased: 1 })
    expect(row).toMatchObject({
      userId: null,
      actorId: null,
      ipAddress: null,
      userAgent: null,
      erasedFields: 'user,actor,client',
    })
  })
})
