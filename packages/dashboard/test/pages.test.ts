import { admin, adminAccessControl, adminUserRole, plainUserRole } from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { openAdmin, setup } from './fixtures'

describe('pages', () => {
  it('shows the overview with totals and recent activity', async () => {
    // Arrange
    const { boss, person } = await openAdmin()
    await person('Ada')

    // Act
    const { status, html } = await boss.browser.page()

    // Assert
    expect(status).toBe(200)
    expect(html).toContain('Signed in as boss@example.com')
    expect(html).toContain('aria-current="page"')
    expect(html).toContain('ada@example.com')
  })

  it('escapes what users typed, so a name cannot inject markup', async () => {
    // Arrange
    const { boss, person } = await openAdmin()
    const evil = await person('<img src=x onerror=alert(1)>')

    // Act
    const list = await boss.browser.page('/users')
    const detail = await boss.browser.page(`/users/${evil.id}`)

    // Assert
    for (const { html } of [list, detail]) {
      expect(html).not.toContain('<img src=x')
      expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    }
  })

  it('searches and filters users, and pages through them', async () => {
    // Arrange
    const { boss, person, token } = await openAdmin()
    const ada = await person('Ada')
    await person('Grace')
    await boss.browser.form('/actions/ban', { token, userId: ada.id, length: '0' })

    // Act
    const search = await boss.browser.page('/users?q=grace')
    const banned = await boss.browser.page('/users?filter=banned')
    const odd = await boss.browser.page('/users?filter=nonsense&offset=-4')

    // Assert
    expect(search.html).toContain('grace@example.com')
    expect(search.html).not.toContain('ada@example.com')
    expect(banned.html).toContain('ada@example.com')
    expect(banned.html).not.toContain('grace@example.com')
    expect(odd.status).toBe(200)
  })

  it('shows one user with their access controls and sessions', async () => {
    // Arrange
    const { boss, person } = await openAdmin()
    const ada = await person('Ada')

    // Act
    const { status, html } = await boss.browser.page(`/users/${ada.id}`)
    const self = await boss.browser.page(`/users/${boss.id}`)
    const missing = await boss.browser.page('/users/nobody')
    const garbled = await boss.browser.page('/users/%E0%A4%A')

    // Assert
    expect(status).toBe(200)
    expect(html).toContain('action="/auth-admin/actions/ban"')
    expect(html).toContain('action="/auth-admin/actions/revoke-sessions"')
    expect(html).toContain('Type ada@example.com to confirm')
    expect(self.html).not.toContain('actions/remove-user')
    expect(missing.status).toBe(404)
    expect(garbled.status).toBe(404)
  })

  it('lists sessions, organizations and API keys without secrets', async () => {
    // Arrange
    const { boss, person } = await openAdmin()
    const ada = await person('Ada')
    await ada.browser.api('/organization/create', { name: 'Ada Labs', slug: 'ada-labs' })
    const created = await ada.browser.api('/api-key/create', { name: 'Build bot' })
    const { key } = (await created.json()) as { key: string }

    // Act
    const sessions = await boss.browser.page('/sessions')
    const orgs = await boss.browser.page('/organizations')
    const keys = await boss.browser.page('/api-keys')

    // Assert
    expect(sessions.html).toContain('ada@example.com')
    expect(orgs.html).toContain('Ada Labs')
    expect(keys.html).toContain('Build bot')
    expect(keys.html).not.toContain(key)
  })

  it('filters the audit log by event type and user', async () => {
    // Arrange
    const { boss, person, token } = await openAdmin()
    const ada = await person('Ada')
    await boss.browser.form('/actions/set-role', { token, userId: ada.id, role: 'admin' })

    // Act
    const byType = await boss.browser.page('/audit-log?type=admin.role-changed')
    const byUser = await boss.browser.page(`/audit-log?userId=${ada.id}`)
    const none = await boss.browser.page('/audit-log?type=nothing.here')

    // Assert
    expect(byType.html).toContain('admin.role-changed')
    expect(byType.html).not.toContain('user.signed-up')
    expect(byUser.html).toContain('admin.role-changed')
    expect(none.status).toBe(200)
  })

  it('shows fixed text for result notices, never what the address says', async () => {
    // Arrange
    const { boss } = await openAdmin()

    // Act
    const done = await boss.browser.page('/?done=banned')
    const odd = await boss.browser.page('/?error=<b>hi</b>')

    // Assert
    expect(done.html).toContain('class="notice')
    expect(odd.html).not.toContain('<b>hi</b>')
    expect(odd.html).toContain('That did not work. Try again.')
  })
})

describe('without the optional plugins', () => {
  it('explains which plugin to add on each page', async () => {
    // Arrange
    const { person } = setup({ stepUpWithin: false }, [admin()])
    const { browser } = await person('Boss', 'admin')

    // Act
    const home = await browser.page()
    const orgs = await browser.page('/organizations')
    const keys = await browser.page('/api-keys')
    const audit = await browser.page('/audit-log')

    // Assert
    expect(home.html).toContain('auditLog')
    expect(orgs.html).toContain('Add the organization plugin')
    expect(keys.html).toContain('Add the apiKey plugin')
    expect(audit.status).toBe(200)
  })

  it('tells a role that cannot list sessions so, instead of showing them', async () => {
    // Arrange
    const helper = adminAccessControl.newRole({ user: ['list', 'get'] })
    const roles = { admin: adminUserRole, user: plainUserRole, helper }
    const { person } = setup({ stepUpWithin: false }, [admin({ roles })])
    const { browser } = await person('Helper', 'helper')

    // Act
    const sessions = await browser.page('/sessions')

    // Assert
    expect(sessions.html).toContain('Your role cannot see this list.')
  })
})
