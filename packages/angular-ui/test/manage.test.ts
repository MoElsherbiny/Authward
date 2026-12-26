import { afterEach, describe, expect, it, vi } from 'vitest'
import { ui } from './lib'
import { button, byLabel, choose, click, fakeClient, flush, render, submit, type } from './render'

const { ApiKeys, OrganizationMembers, Sessions } = ui

afterEach(() => {
  document.body.innerHTML = ''
})

const member = (id: string, userId: string, role: string) => ({
  id,
  organizationId: 'o1',
  userId,
  role,
  user: { id: userId, name: `Name ${id}`, email: `${id}@a.test`, image: null },
})

describe('Angular account management screens', () => {
  it('members: changes a role, removes on the second press, and leaves', async () => {
    // Arrange
    const client = fakeClient()
    const people = [member('m1', 'u1', 'owner'), member('m2', 'u2', 'member')]
    for (let i = 0; i < 3; i += 1)
      client.reply('/organization/list-members', { data: people, error: null })
    client.reply('/organization/list-invitations', { data: [], error: null })
    const onLeave = vi.fn()
    const provider = { client }
    const props = { organizationId: 'o1', currentUserId: 'u1', left: onLeave }
    const { container } = await render(OrganizationMembers, props, provider)
    await flush()
    // Act
    await choose(byLabel(container, 'Role for Name m2'), 'admin')
    await click(button(container, 'Save'))
    await click(button(container, 'Remove'))
    const early = client.requests.filter((r) => r.path === '/organization/remove-member').length
    await click(button(container, 'Press again to confirm'))
    await click(button(container, 'Leave organization'))
    await click(button(container, 'Press again to confirm'))
    // Assert
    const body = (path: string) => client.requests.find((r) => r.path === path)?.body
    expect(early).toBe(0)
    expect(body('/organization/update-member-role')).toEqual({
      organizationId: 'o1',
      memberId: 'm2',
      role: 'admin',
    })
    expect(body('/organization/remove-member')).toEqual({
      organizationId: 'o1',
      memberIdOrEmail: 'm2',
    })
    expect(onLeave).toHaveBeenCalled()
  })

  it('API keys: shows a new secret once and forgets it', async () => {
    // Arrange
    const client = fakeClient()
    const key = { id: 'k1', name: 'CI', start: 'ag_ab', enabled: true }
    client.reply('/api-key/list', { data: { apiKeys: [] }, error: null })
    client.reply('/api-key/create', { data: { key: 'ag_full_secret', apiKey: {} }, error: null })
    client.reply('/api-key/list', { data: { apiKeys: [key] }, error: null })
    const { container } = await render(ApiKeys, {}, { client })
    // Act
    await type(byLabel(container, 'Key name'), 'Deploy')
    await choose(byLabel(container, 'Works for'), '0')
    await submit(container)
    const shown = container.textContent
    await click(button(container, 'I copied the key'))
    // Assert
    expect(client.requests.find((r) => r.path === '/api-key/create')?.body).toEqual({
      name: 'Deploy',
      expiresIn: null,
    })
    expect(shown).toContain('ag_full_secret')
    expect(container.textContent).not.toContain('ag_full_secret')
  })

  it('sessions: marks this device and signs out another after a second press', async () => {
    // Arrange
    const client = fakeClient()
    const now = '2026-12-01T10:00:00Z'
    const sessions = [
      { id: 's1', token: 't1', userAgent: 'Mozilla/5.0 Chrome/120 Windows', createdAt: now },
      { id: 's2', token: 't2', userAgent: 'Mozilla/5.0 Safari/17 Macintosh', createdAt: now },
    ]
    client.reply('/list-sessions', { data: sessions, error: null })
    const { container } = await render(Sessions, { currentSessionId: 's1' }, { client })
    await flush()
    // Act
    await click(button(container, 'Sign out'))
    const early = client.requests.filter((r) => r.path === '/revoke-session').length
    await click(button(container, 'Press again to confirm'))
    // Assert
    expect(container.querySelector('.ag-badge')?.textContent).toBe('This device')
    expect(early).toBe(0)
    expect(client.requests.find((r) => r.path === '/revoke-session')?.body).toEqual({
      sessionId: 's2',
    })
  })
})
