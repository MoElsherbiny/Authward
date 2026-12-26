import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiKeys, AuthUIProvider, OrganizationMembers } from '../src'
import { button, byLabel, choose, click, fakeClient, flush, render, submit, type } from './render'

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
const invitation = {
  id: 'i1',
  email: 'new@a.test',
  role: 'member',
  status: 'pending',
  expiresAt: '2030-01-01T00:00:00Z',
}

describe('OrganizationMembers', () => {
  it('changes a role, removes on the second press, and leaves', async () => {
    // Arrange
    const client = fakeClient()
    const people = [member('m1', 'u1', 'owner'), member('m2', 'u2', 'member')]
    for (let i = 0; i < 3; i += 1)
      client.reply('/organization/list-members', { data: people, error: null })
    client.reply('/organization/list-invitations', { data: [], error: null })
    const onLeave = vi.fn()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <OrganizationMembers organizationId="o1" currentUserId="u1" onLeave={onLeave} />
      </AuthUIProvider>,
    )
    await flush()
    // Act
    const rows = [...container.querySelectorAll('li')].map((li) => li.textContent)
    await choose(byLabel(container, 'Role for Name m2'), 'admin')
    await click(button(container, 'Save'))
    await flush()
    await click(button(container, 'Remove'))
    await click(button(container, 'Press again to confirm'))
    await flush()
    await click(button(container, 'Leave organization'))
    await click(button(container, 'Press again to confirm'))
    await flush()
    // Assert
    expect(rows[0]).toContain('Name m1 (You)')
    expect(container.textContent).toContain('No invitations waiting.')
    const body = (path: string) => client.requests.find((r) => r.path === path)?.body
    expect(body('/organization/update-member-role')).toEqual({
      organizationId: 'o1',
      memberId: 'm2',
      role: 'admin',
    })
    expect(body('/organization/remove-member')).toEqual({
      organizationId: 'o1',
      memberIdOrEmail: 'm2',
    })
    expect(body('/organization/leave')).toEqual({ organizationId: 'o1' })
    expect(onLeave).toHaveBeenCalled()
  })

  it('invites, reloads pending invitations and cancels one', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/list-members', { data: [], error: null })
    client.reply('/organization/list-invitations', { data: [], error: null })
    client.reply('/organization/list-invitations', { data: [invitation], error: null })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <OrganizationMembers roles={['member', 'billing']} />
      </AuthUIProvider>,
    )
    await flush()
    // Act
    await type(byLabel(container, 'Email'), 'New@A.test')
    await choose(byLabel(container, 'Role'), 'billing')
    await submit(container)
    await flush()
    const listed = container.textContent
    await click(button(container, 'Cancel'))
    await click(button(container, 'Press again to confirm'))
    await flush()
    // Assert
    expect(client.requests.find((r) => r.path === '/organization/invite-member')?.body).toEqual({
      email: 'new@a.test',
      role: 'billing',
    })
    expect(listed).toContain('The invitation is sent.')
    expect(listed).toContain('new@a.test')
    expect(client.requests.find((r) => r.path === '/organization/cancel-invitation')?.body).toEqual(
      {
        invitationId: 'i1',
      },
    )
  })

  it('hides the invite form when asked', async () => {
    // Arrange
    const client = fakeClient()
    // Act
    const { container } = await render(
      <AuthUIProvider client={client}>
        <OrganizationMembers canInvite={false} />
      </AuthUIProvider>,
    )
    await flush()
    // Assert
    expect(container.querySelector('form')).toBeNull()
  })
})

describe('ApiKeys', () => {
  const key = {
    id: 'k1',
    name: 'CI',
    start: 'ag_ab',
    enabled: true,
    expiresAt: null,
    lastUsedAt: null,
  }

  it('creates a key, shows the secret once, and forgets it', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/api-key/list', { data: { apiKeys: [] }, error: null })
    client.reply('/api-key/create', { data: { key: 'ag_full_secret', apiKey: {} }, error: null })
    client.reply('/api-key/list', { data: { apiKeys: [key] }, error: null })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <ApiKeys />
      </AuthUIProvider>,
    )
    await flush()
    const empty = container.textContent
    // Act
    await type(byLabel(container, 'Key name'), 'Deploy')
    await choose(byLabel(container, 'Works for'), '0')
    await submit(container)
    await flush()
    const shown = container.textContent
    await click(button(container, 'I copied the key'))
    // Assert
    expect(empty).toContain('No API keys yet.')
    expect(client.requests.find((r) => r.path === '/api-key/create')?.body).toEqual({
      name: 'Deploy',
      expiresIn: null,
    })
    expect(shown).toContain('ag_full_secret')
    expect(shown).toContain('ag_ab…')
    expect(container.textContent).not.toContain('ag_full_secret')
  })

  it('turns a key off, rotates it with a one-time secret, and deletes it', async () => {
    // Arrange
    const client = fakeClient()
    for (let i = 0; i < 4; i += 1)
      client.reply('/api-key/list', { data: { apiKeys: [key] }, error: null })
    client.reply('/api-key/rotate', { data: { key: 'ag_rotated', apiKey: {} }, error: null })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <ApiKeys />
      </AuthUIProvider>,
    )
    await flush()
    // Act
    await click(button(container, 'Turn off'))
    await flush()
    await click(button(container, 'New secret'))
    await click(button(container, 'Press again to confirm'))
    await flush()
    const rotated = container.textContent
    await click(button(container, 'I copied the key'))
    await click(button(container, 'Delete'))
    await click(button(container, 'Press again to confirm'))
    await flush()
    // Assert
    expect(client.requests.find((r) => r.path === '/api-key/update')?.body).toEqual({
      keyId: 'k1',
      enabled: false,
    })
    expect(rotated).toContain('ag_rotated')
    expect(container.textContent).not.toContain('ag_rotated')
    expect(client.requests.find((r) => r.path === '/api-key/delete')?.body).toEqual({ keyId: 'k1' })
  })
})
