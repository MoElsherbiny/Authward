import { memoryAdapter } from '@authward/memory'
import { describe, expect, it } from 'vitest'
import { adminAccessControl, adminUserRole } from '../../src/admin/access'
import { adminAuth } from '../fixtures/admin'
import { Browser } from '../fixtures/harness'

type Json = Record<string, unknown>

const support = adminAccessControl.newRole({ user: ['list', 'get', 'ban'], session: ['list'] })
const roles = { admin: adminUserRole, support, user: adminAccessControl.newRole({}) }

/** Every admin route, with a body that would pass validation. */
function routes(userId: string): [string, Json | undefined][] {
  return [
    ['/admin/list-users', undefined],
    [`/admin/get-user?userId=${userId}`, undefined],
    [`/admin/list-user-sessions?userId=${userId}`, undefined],
    ['/admin/create-user', { email: 'new@example.com', name: 'New', password: 'a long new pass' }],
    ['/admin/update-user', { userId, data: { name: 'X' } }],
    ['/admin/set-role', { userId, role: 'admin' }],
    ['/admin/ban-user', { userId }],
    ['/admin/unban-user', { userId }],
    ['/admin/set-user-password', { userId, newPassword: 'a long new pass' }],
    ['/admin/remove-user', { userId }],
    ['/admin/revoke-user-session', { userId, sessionId: 'any' }],
    ['/admin/revoke-user-sessions', { userId }],
    ['/admin/impersonate-user', { userId }],
  ]
}

describe('admin: who may do what', () => {
  it('refuses every admin route to a signed-in user without a role, and to nobody signed in', async () => {
    // Arrange
    const { auth, person } = adminAuth()
    const ada = await person('Ada')
    const bob = await person('Bob')
    const stranger = new Browser(auth)

    // Act
    const asUser = await Promise.all(
      routes(bob.id).map(([path, body]) => ada.browser.call(path, body ? { body } : {})),
    )
    const asNobody = await Promise.all(
      routes(bob.id).map(([path, body]) => stranger.call(path, body ? { body } : {})),
    )

    // Assert
    expect(asUser.map((response) => response.status)).toEqual(routes('').map(() => 403))
    expect(asNobody.map((response) => response.status)).toEqual(routes('').map(() => 401))
  })

  it('never lets sign-up or a profile edit set a role or lift a ban', async () => {
    // Arrange
    const { auth, person } = adminAuth()
    const mallory = new Browser(auth, { 'x-real-ip': '10.9.9.9' })

    // Act
    const signUp = await mallory.json<{ user: Json }>('/sign-up/email', {
      body: { name: 'M', email: 'm@example.com', password: 'correct horse battery', role: 'admin' },
    })
    const edit = await mallory.json('/update-user', {
      body: { name: 'M2', role: 'admin', banned: false },
    })
    const ada = await person('Ada', 'admin')
    const seen = await ada.browser.json<Json>(
      `/admin/get-user?userId=${String(signUp.data.user.id)}`,
    )

    // Assert
    expect(edit.status).toBe(200)
    expect(seen.data).toMatchObject({ name: 'M2', role: 'user', banned: false })
  })

  it('lets a limited role do only what it was given, and never touch a stronger account', async () => {
    // Arrange
    const { person } = adminAuth({ roles })
    const boss = await person('Boss', 'admin')
    const helper = await person('Helper', 'support')
    const carol = await person('Carol')

    // Act
    const list = await helper.browser.call('/admin/list-users')
    const banCarol = await helper.browser.call('/admin/ban-user', { body: { userId: carol.id } })
    const banBoss = await helper.browser.call('/admin/ban-user', { body: { userId: boss.id } })
    const promote = await helper.browser.call('/admin/set-role', {
      body: { userId: carol.id, role: 'admin' },
    })
    const getBoss = await helper.browser.call(`/admin/get-user?userId=${boss.id}`)

    // Assert
    expect([list.status, banCarol.status]).toEqual([200, 200])
    expect([banBoss.status, promote.status, getBoss.status]).toEqual([403, 403, 403])
  })

  it('stops an admin from granting a role stronger than their own', async () => {
    // Arrange
    const manager = adminAccessControl.newRole({ user: ['list', 'get', 'set-role'] })
    const { person } = adminAuth({ roles: { ...roles, manager } })
    const max = await person('Max', 'manager')
    const carol = await person('Carol')

    // Act
    const toSupport = await max.browser.call('/admin/set-role', {
      body: { userId: carol.id, role: 'support' },
    })
    const toUnknown = await max.browser.json('/admin/set-role', {
      body: { userId: carol.id, role: 'ghost' },
    })
    const self = await max.browser.json('/admin/set-role', {
      body: { userId: max.id, role: 'user' },
    })

    // Assert
    expect(toSupport.status).toBe(403)
    expect(toUnknown.data).toMatchObject({ code: 'ADMIN_ROLE_NOT_FOUND' })
    expect(self.data).toMatchObject({ code: 'CANNOT_ACT_ON_SELF' })
  })

  it('treats listed admin ids as owners whom no other admin can act on', async () => {
    // Arrange
    const database = memoryAdapter()
    const owner = await adminAuth({}, { database }).person('Owner')
    const scoped = adminAuth({ adminUserIds: [owner.id] }, { database })
    const deputy = await scoped.person('Deputy', 'admin')
    const signedIn = await scoped.signInAs(owner.email)

    // Act
    const ban = await deputy.browser.json('/admin/ban-user', { body: { userId: owner.id } })
    const list = await signedIn.browser.call('/admin/list-users')

    // Assert
    expect(ban.data).toMatchObject({ code: 'ADMIN_PERMISSION_DENIED' })
    expect(list.status).toBe(200)
  })

  it('answers has-permission for the signed-in user only', async () => {
    // Arrange
    const { person } = adminAuth({ roles })
    const helper = await person('Helper', 'support')

    // Act
    const ban = await helper.browser.json('/admin/has-permission', {
      body: { permission: { user: ['ban'] } },
    })
    const remove = await helper.browser.json('/admin/has-permission', {
      body: { permission: 'user:delete' },
    })

    // Assert
    expect(ban.data).toEqual({ success: true })
    expect(remove.data).toEqual({ success: false })
  })
})
