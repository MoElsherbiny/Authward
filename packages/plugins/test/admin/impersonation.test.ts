import { afterEach, describe, expect, it, vi } from 'vitest'
import { adminAuth } from '../fixtures/admin'
import type { Browser } from '../fixtures/harness'

type Json = Record<string, unknown>
type Session = { user: { id: string }; session: { impersonatedBy?: string } } | null

afterEach(() => void vi.useRealTimers())

async function impersonating() {
  const setup = adminAuth()
  const ada = await setup.person('Ada', 'admin')
  const bob = await setup.person('Bob')
  const start = await ada.browser.json<{ user: Json }>('/admin/impersonate-user', {
    body: { userId: bob.id },
  })
  return { ...setup, ada, bob, start }
}

const sessionOf = async (browser: Browser) => (await browser.json<Session>('/get-session')).data

describe('admin: impersonation', () => {
  it('signs the admin in as the user, with a marker the app can show', async () => {
    // Arrange
    const { ada, bob, start, events } = await impersonating()

    // Act
    const session = await sessionOf(ada.browser)

    // Assert
    expect(start.status).toBe(200)
    expect(session?.user.id).toBe(bob.id)
    expect(session?.session.impersonatedBy).toBe(ada.id)
    expect(events.find((e) => e.type === 'admin.impersonation-started')).toMatchObject({
      actorId: ada.id,
      userId: bob.id,
    })
  })

  it('refuses every change to the user’s account while impersonating', async () => {
    // Arrange
    const { ada, bob } = await impersonating()
    const attempts: [string, Json][] = [
      ['/change-password', { currentPassword: 'x', newPassword: 'a long new pass' }],
      ['/change-email', { newEmail: 'evil@example.com' }],
      ['/delete-user', {}],
      ['/update-user', { name: 'Evil' }],
      ['/revoke-sessions', {}],
      ['/admin/ban-user', { userId: bob.id }],
    ]

    // Act
    const answers = await Promise.all(
      attempts.map(([path, body]) => ada.browser.json(path, { body })),
    )
    const callback = await ada.browser.json('/delete-user/callback?token=abc')
    const listUsers = await ada.browser.json('/admin/list-users')

    // Assert
    for (const answer of [...answers, callback, listUsers])
      expect(answer.data).toMatchObject({ code: 'IMPERSONATION_FORBIDDEN' })
  })

  it('stops: ends the user session and gives the admin a fresh session of their own', async () => {
    // Arrange
    const { ada, events, auth } = await impersonating()
    const stolen = [...ada.browser.cookies]

    // Act
    const stop = await ada.browser.json('/admin/stop-impersonating', { post: true })
    const back = await sessionOf(ada.browser)
    const again = await ada.browser.json('/admin/stop-impersonating', { post: true })
    const context = await auth.$context
    const replay = await auth.handler(
      new Request('http://app.test/api/auth/get-session', {
        headers: { cookie: stolen.map(([name, value]) => `${name}=${value}`).join('; ') },
      }),
    )

    // Assert
    expect(stop.status).toBe(200)
    expect(back?.user.id).toBe(ada.id)
    expect(back?.session.impersonatedBy).toBeUndefined()
    expect(again.data).toMatchObject({ code: 'NOT_IMPERSONATING' })
    expect(await replay.json()).toBeNull()
    expect(await context.store.count('impersonation', [])).toBe(0)
    expect(events.some((e) => e.type === 'admin.impersonation-stopped')).toBe(true)
  })

  it('ends on its own after the set time and is never extended', async () => {
    // Arrange
    const { ada, bob } = await impersonating()

    // Act
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 1_800_000 })
    const halfway = await sessionOf(ada.browser)
    vi.setSystemTime(Date.now() + 1_801_000)
    const after = await sessionOf(ada.browser)

    // Assert
    expect(halfway?.user.id).toBe(bob.id)
    expect(after).toBeNull()
  })

  it('never impersonates an admin, the admin themselves, or a banned user', async () => {
    // Arrange
    const { person } = adminAuth()
    const ada = await person('Ada', 'admin')
    const max = await person('Max', 'admin')
    const bob = await person('Bob')
    await ada.browser.call('/admin/ban-user', { body: { userId: bob.id } })

    // Act
    const other = await ada.browser.json('/admin/impersonate-user', { body: { userId: max.id } })
    const self = await ada.browser.json('/admin/impersonate-user', { body: { userId: ada.id } })
    const banned = await ada.browser.json('/admin/impersonate-user', { body: { userId: bob.id } })

    // Assert
    expect(other.data).toMatchObject({ code: 'CANNOT_IMPERSONATE_ADMIN' })
    expect(self.data).toMatchObject({ code: 'CANNOT_ACT_ON_SELF' })
    expect(banned.data).toMatchObject({ code: 'ADMIN_PERMISSION_DENIED' })
  })

  it('refuses options that would open the user’s security settings to impersonation', () => {
    // Arrange, Act and Assert
    expect(() => adminAuth({ impersonationAllowedPaths: ['/change-password'] })).toThrow(
      /can never be opened/,
    )
    expect(() => adminAuth({ impersonationSessionDuration: 10 })).toThrow(/60 to 86400/)
    expect(() => adminAuth({ defaultRole: 'ghost' })).toThrow(/not one of the roles/)
    expect(() => adminAuth({ stepUpWithin: 5 })).toThrow(/30 to 3600/)
  })
})
