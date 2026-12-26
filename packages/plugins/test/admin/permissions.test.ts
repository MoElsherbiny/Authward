import { describe, expect, it } from 'vitest'
import { adminAccessControl, adminStatements, plainUserRole } from '../../src/admin/access'
import { adminAuth } from '../fixtures/admin'

type Permissions = { permissions: Record<string, string[]> }

describe('admin permissions', () => {
  it('lists what the role allows, and nothing for others or while impersonating', async () => {
    // Arrange
    const support = adminAccessControl.newRole({ user: ['list', 'ban'] })
    const { person } = adminAuth({ roles: { support, user: plainUserRole } })
    const sue = await person('Sue', 'support')
    const bob = await person('Bob')

    // Act
    const mine = await sue.browser.json<Permissions>('/admin/permissions')
    const none = await bob.browser.json<Permissions>('/admin/permissions')

    // Assert
    expect(mine.data.permissions).toEqual({ user: ['list', 'ban'] })
    expect(none.data.permissions).toEqual({})
  })

  it('gives the full list to a named owner', async () => {
    // Arrange
    const { person } = adminAuth()
    const ada = await person('Ada', 'admin')

    // Act
    const { data } = await ada.browser.json<Permissions>('/admin/permissions')

    // Assert
    expect(data.permissions).toEqual(adminStatements)
  })

  it('ends the sessions an admin started as others when that admin is deleted', async () => {
    // Arrange
    const { auth, person } = adminAuth()
    const ada = await person('Ada', 'admin')
    const boss = await person('Boss', 'admin')
    const bob = await person('Bob')
    await ada.browser.call('/admin/impersonate-user', { body: { userId: bob.id } })
    const before = await ada.browser.json<{ user: { id: string } }>('/get-session')

    // Act
    const removed = await boss.browser.call('/admin/remove-user', { body: { userId: ada.id } })
    const after = await ada.browser.call('/get-session')

    // Assert
    expect(before.data.user.id).toBe(bob.id)
    expect(removed.status).toBe(200)
    expect(await after.json()).toBeNull()
    expect(await (await auth.$context).store.count('impersonation')).toBe(0)
  })

  it('denies has-permission while impersonating, even when impersonating an admin', async () => {
    // Arrange
    const { person } = adminAuth({ allowImpersonatingAdmins: true })
    const ada = await person('Ada', 'admin')
    const bob = await person('Bob', 'admin')

    // Act
    const before = await ada.browser.json<{ success: boolean }>('/admin/has-permission', {
      body: { permission: { user: ['ban'] } },
    })
    await ada.browser.call('/admin/impersonate-user', { body: { userId: bob.id } })
    const during = await ada.browser.json<{ success: boolean }>('/admin/has-permission', {
      body: { permission: { user: ['ban'] } },
    })
    const perms = await ada.browser.json<Permissions>('/admin/permissions')

    // Assert
    expect(before.data.success).toBe(true)
    expect(during.data.success).toBe(false)
    expect(perms.data.permissions).toEqual({})
  })
})
