import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiKeys, LinkedAccounts, OrganizationMembers, Sessions } from '../src'
import { button, byLabel, choose, fakeClient, flush, press, render, type } from './render'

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

const body = (client: ReturnType<typeof fakeClient>, path: string) =>
  client.requests.find((request) => request.path === path)?.body

describe('Account management screens (React Native)', () => {
  it('members: changes a role, removes on the second press, and leaves', async () => {
    // Arrange
    const client = fakeClient()
    const people = [member('m1', 'u1', 'owner'), member('m2', 'u2', 'member')]
    for (let i = 0; i < 3; i += 1)
      client.reply('/organization/list-members', { data: people, error: null })
    client.reply('/organization/list-invitations', { data: [], error: null })
    const onLeave = vi.fn()
    const { container } = await render(
      <OrganizationMembers organizationId="o1" currentUserId="u1" onLeave={onLeave} />,
      { client },
    )
    await flush()
    // Act
    await choose(container, 'Role for Name m2', 'Admin')
    await press(button(container, 'Save'))
    await press(button(container, 'Remove'))
    const early = client.requests.filter((r) => r.path === '/organization/remove-member').length
    await press(button(container, 'Press again to confirm'))
    await press(button(container, 'Leave organization'))
    await press(button(container, 'Press again to confirm'))
    // Assert
    expect(early).toBe(0)
    expect(body(client, '/organization/update-member-role')).toEqual({
      organizationId: 'o1',
      memberId: 'm2',
      role: 'admin',
    })
    expect(body(client, '/organization/remove-member')).toEqual({
      organizationId: 'o1',
      memberIdOrEmail: 'm2',
    })
    expect(onLeave).toHaveBeenCalled()
  })

  it('API keys: shows a new secret once, copies it through the app, and forgets it', async () => {
    // Arrange
    const client = fakeClient()
    const copyText = vi.fn()
    const key = { id: 'k1', name: 'CI', start: 'ag_ab', enabled: true }
    client.reply('/api-key/list', { data: { apiKeys: [] }, error: null })
    client.reply('/api-key/create', { data: { key: 'ag_full_secret', apiKey: {} }, error: null })
    client.reply('/api-key/list', { data: { apiKeys: [key] }, error: null })
    const { container } = await render(<ApiKeys />, { client, copyText })
    await flush()
    // Act
    await type(byLabel(container, 'Key name'), 'Deploy')
    await choose(container, 'Works for', 'No expiry')
    await press(button(container, 'Create key'))
    const shown = container.textContent
    await press(button(container, 'Copy'))
    await press(button(container, 'I copied the key'))
    // Assert
    expect(body(client, '/api-key/create')).toEqual({ name: 'Deploy', expiresIn: null })
    expect(shown).toContain('ag_full_secret')
    expect(copyText).toHaveBeenCalledWith('ag_full_secret')
    expect(container.textContent).not.toContain('ag_full_secret')
  })

  it('API keys: hides the copy button when the app gives no clipboard', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/api-key/list', { data: { apiKeys: [] }, error: null })
    client.reply('/api-key/create', { data: { key: 'ag_full_secret', apiKey: {} }, error: null })
    const { container } = await render(<ApiKeys />, { client })
    await flush()
    // Act
    await type(byLabel(container, 'Key name'), 'Deploy')
    await press(button(container, 'Create key'))
    // Assert
    expect(container.textContent).toContain('ag_full_secret')
    expect(button(container, 'Copy')).toBeUndefined()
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
    const { container } = await render(<Sessions currentSessionId="s1" />, { client })
    await flush()
    // Act
    await press(button(container, 'Sign out'))
    const early = client.requests.filter((r) => r.path === '/revoke-session').length
    await press(button(container, 'Press again to confirm'))
    // Assert
    expect(container.textContent).toContain('This device')
    expect(early).toBe(0)
    expect(body(client, '/revoke-session')).toEqual({ sessionId: 's2' })
  })

  it('linked accounts: opens only the https address the server returns', async () => {
    // Arrange
    const client = fakeClient()
    const openURL = vi.fn()
    client.reply('/list-accounts', { data: [], error: null })
    client.reply('/link-social', { data: { url: 'javascript:alert(1)' }, error: null })
    client.reply('/link-social', { data: { url: 'https://github.com/login' }, error: null })
    const providers = [{ id: 'github', label: 'GitHub' }]
    const { container } = await render(
      <LinkedAccounts providers={providers} openURL={openURL} callbackURL="myapp://done" />,
      { client },
    )
    await flush()
    // Act
    await press(button(container, 'Connect GitHub'))
    await press(button(container, 'Connect GitHub'))
    // Assert
    expect(openURL).toHaveBeenCalledTimes(1)
    expect(openURL).toHaveBeenCalledWith('https://github.com/login')
  })
})
