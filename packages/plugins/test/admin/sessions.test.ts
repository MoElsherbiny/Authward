import { describe, expect, it } from 'vitest'
import { adminAuth } from '../fixtures/admin'

type Json = Record<string, unknown>

describe('admin: sessions', () => {
  it('lists a user’s sessions without tokens and ends one or all of them', async () => {
    // Arrange
    const { person, signInAs } = adminAuth()
    const ada = await person('Ada', 'admin')
    const bob = await person('Bob')
    const phone = await signInAs(bob.email)

    // Act
    const listed = await ada.browser.json<{ sessions: Json[] }>(
      `/admin/list-user-sessions?userId=${bob.id}`,
    )
    const first = listed.data.sessions[0]
    const one = await ada.browser.json('/admin/revoke-user-session', {
      body: { userId: bob.id, sessionId: String(first?.id) },
    })
    const all = await ada.browser.json('/admin/revoke-user-sessions', { body: { userId: bob.id } })
    const left = await ada.browser.json<{ sessions: Json[] }>(
      `/admin/list-user-sessions?userId=${bob.id}`,
    )

    // Assert
    expect(listed.data.sessions).toHaveLength(2)
    expect(JSON.stringify(listed.data)).not.toMatch(/token/i)
    expect([one.status, all.status]).toEqual([200, 200])
    expect(left.data.sessions).toHaveLength(0)
    expect((await phone.browser.json('/get-session')).data).toBeNull()
  })

  it('refuses to end a session through a user it does not belong to', async () => {
    // Arrange
    const { person, auth } = adminAuth()
    const ada = await person('Ada', 'admin')
    const bob = await person('Bob')
    const carol = await person('Carol')
    const context = await auth.$context
    const [carolSession] = await context.sessions.listForUser(carol.id)

    // Act
    const crossed = await ada.browser.json('/admin/revoke-user-session', {
      body: { userId: bob.id, sessionId: String(carolSession?.id) },
    })

    // Assert
    expect(crossed.data).toMatchObject({ code: 'ADMIN_SESSION_NOT_FOUND' })
    expect((await carol.browser.json('/get-session')).data).not.toBeNull()
  })
})
