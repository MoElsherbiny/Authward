import { describe, expect, it } from 'vitest'
import { admin } from '../../src/admin/plugin'
import { auditLog } from '../../src/audit-log/plugin'
import type { AuditPage } from '../../src/audit-log/types'
import { Browser, PASSWORD, pluginAuth, proveSession } from '../fixtures/harness'

describe('admin set-user-password safety', () => {
  it('attributes password.reset to the admin, skips known_device cookie, and hides admin info from target audit log', async () => {
    // Arrange
    const { auth, events } = pluginAuth([auditLog(), admin({ stepUpWithin: false })])
    const boss = new Browser(auth, { 'x-real-ip': '10.0.0.1', 'user-agent': 'AdminBrowser/1' })
    const bob = new Browser(auth, { 'x-real-ip': '203.0.113.55', 'user-agent': 'UserBrowser/1' })
    const bossSignUp = await boss.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Boss', email: 'boss@example.com', password: PASSWORD },
    })
    const bobSignUp = await bob.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Bob', email: 'bob@example.com', password: PASSWORD },
    })
    const context = await auth.$context
    await context.store.update('user', [{ field: 'id', value: bossSignUp.data.user.id }], {
      role: 'admin',
    })
    await proveSession(auth, boss)

    // Act
    const response = await boss.call('/admin/set-user-password', {
      body: { userId: bobSignUp.data.user.id, newPassword: 'brand new admin phrase' },
    })
    const setCookies = response.headers.getSetCookie().join(';')
    const bobFresh = new Browser(auth, {
      'x-real-ip': '203.0.113.55',
      'user-agent': 'UserBrowser/1',
    })
    await bobFresh.call('/sign-in/email', {
      body: { email: 'bob@example.com', password: 'brand new admin phrase' },
    })
    const targetAudit = await bobFresh.json<AuditPage>('/audit-log/list')

    // Assert
    expect(response.status).toBe(200)
    expect(setCookies).not.toContain('known_device')
    expect(boss.has('known_device')).toBe(false)
    const resetEvent = events.find((e) => e.type === 'password.reset')
    expect(resetEvent).toMatchObject({
      userId: bobSignUp.data.user.id,
      actorId: bossSignUp.data.user.id,
    })
    const targetReset = targetAudit.data.events.find((e) => e.type === 'password.reset')
    expect(targetReset).toBeDefined()
    expect(targetReset?.actorId).toBeNull()
    expect(targetReset?.sessionId).toBeNull()
    expect(targetReset?.ipAddress).toBeNull()
    expect(targetReset?.userAgent).toBeNull()
  })
})
