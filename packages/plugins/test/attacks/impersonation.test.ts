import { describe, expect, it } from 'vitest'
import { adminAuth } from '../fixtures/admin'

async function impersonating(extra: Parameters<typeof adminAuth>[1] = {}) {
  const made = adminAuth({}, extra)
  const boss = await made.person('Boss', 'admin')
  const bob = await made.person('Bob')
  await boss.browser.json('/admin/impersonate-user', { body: { userId: bob.id } })
  return { ...made, boss, bob }
}

describe('attacks through impersonation', () => {
  it('stays shorter than a normal session, so it is never extended', async () => {
    // Arrange
    const { auth, bob } = await impersonating({ session: { expiresIn: 3600, updateAge: 300 } })
    const context = await auth.$context
    const [session] = (await context.sessions.listForUser(bob.id)).filter(
      (s) => s.expiresAt.getTime() - s.createdAt.getTime() < 3_590_000,
    )
    if (!session) throw new Error('no impersonation session')

    // Act: the session as it looks once it is due for a refresh.
    const old = { ...session, expiresAt: new Date(session.expiresAt.getTime() - 1_800_000) }
    const result = await context.sessions.refreshIfDue(old)

    // Assert
    expect(result.refreshed).toBe(false)
  })

  it('stays marked and restricted even when its record has run out', async () => {
    // Arrange
    const { auth, boss } = await impersonating()
    const context = await auth.$context
    await context.store.updateMany('impersonation', [], { expiresAt: new Date(0) })

    // Act
    const change = await boss.browser.json<{ code: string }>('/change-email', {
      body: { newEmail: 'mine@example.com' },
    })
    const session = await boss.browser.json<{ session: { impersonatedBy?: string } }>(
      '/get-session',
    )

    // Assert
    expect(change.data.code).toBe('IMPERSONATION_FORBIDDEN')
    expect(session.data.session.impersonatedBy).toBe(boss.id)
  })

  it.each([
    ['banned', '/admin/ban-user', {}],
    ['demoted', '/admin/set-role', { role: 'user' }],
  ])('ends when the admin is %s', async (_name, path, body) => {
    // Arrange
    const { person, boss } = await impersonating()
    const other = await person('Other', 'admin')

    // Act
    const done = await other.browser.json(path, { body: { userId: boss.id, ...body } })
    const after = await boss.browser.json('/get-session')

    // Assert
    expect(done.status).toBe(200)
    expect(after.data).toBeNull()
  })
})
