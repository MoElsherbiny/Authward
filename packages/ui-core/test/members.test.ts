import { describe, expect, it } from 'vitest'
import { invitationsFlow, inviteMemberFlow, membersFlow } from '../src'
import { fail, fakeClient, ok } from './fake-client'

const member = (id: string, userId: string, role = 'member') => ({
  id,
  organizationId: 'o1',
  userId,
  role,
  user: { id: userId, name: `User ${id}`, email: `${id}@a.test`, image: null },
})

describe('membersFlow', () => {
  it('asks for the next pages of a long list, and stops at an empty one', async () => {
    // Arrange
    const client = fakeClient()
    const page = (ids: string[]) => ok({ items: ids.map((id) => member(id, id)), total: 4 })
    client.reply('/organization/list-members', page(['m1', 'm2']))
    client.reply('/organization/list-members', page(['m3']))
    client.reply('/organization/list-members', page([]))
    const flow = membersFlow(client, { organizationId: 'o1' })
    // Act
    await flow.load()
    // Assert
    expect(flow.get().items.map((item) => item.id)).toEqual(['m1', 'm2', 'm3'])
    expect(client.requests.map((request) => request.query)).toEqual([
      { organizationId: 'o1' },
      { organizationId: 'o1', offset: 2 },
      { organizationId: 'o1', offset: 3 },
    ])
  })

  it('lists members, marks you, and changes a role inside the allowed list', async () => {
    // Arrange
    const client = fakeClient()
    client.reply(
      '/organization/list-members',
      ok({ items: [member('m1', 'u1', 'owner'), member('m2', 'u2')], total: 2 }),
    )
    const flow = membersFlow(client, { organizationId: 'o1', currentUserId: 'u1' })
    await flow.load()
    // Act
    const refused = await flow.updateRole('m2', 'superuser')
    const changed = await flow.updateRole('m2', 'admin')
    // Assert
    expect(flow.get().items.map((item) => item.self)).toEqual([true, false])
    expect(client.requests[0]?.query).toEqual({ organizationId: 'o1' })
    expect(refused).toBe(false)
    expect(changed).toBe(true)
    const sent = client.requests.filter((r) => r.path === '/organization/update-member-role')
    expect(sent).toHaveLength(1)
    expect(sent[0]?.body).toEqual({ organizationId: 'o1', memberId: 'm2', role: 'admin' })
    expect(flow.get().notice).toBe('notices.roleChanged')
  })

  it('removes others, refuses removing yourself, and leaves', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/list-members', ok([member('m1', 'u1'), member('m2', 'u2')]))
    const flow = membersFlow(client, { currentUserId: 'u1' })
    await flow.load()
    // Act
    const self = await flow.remove('m1')
    const selfError = flow.get().error?.message
    await flow.remove('m2')
    const left = await flow.leave()
    // Assert
    expect(self).toBe(false)
    expect(selfError).toBe('errors.removeSelf')
    const paths = client.requests.map((r) => r.path)
    expect(paths).toContain('/organization/remove-member')
    expect(client.requests.find((r) => r.path === '/organization/remove-member')?.body).toEqual({
      memberIdOrEmail: 'm2',
    })
    expect(left).toBe(true)
    expect(flow.get().notice).toBe('notices.leftOrganization')
  })

  it('shows the last-owner error from the server', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/leave', fail('LAST_OWNER', 400))
    const flow = membersFlow(client, { organizationId: 'o1' })
    // Act
    await flow.leave()
    // Assert
    expect(flow.get().error?.message).toBe('errors.lastOwner')
  })
})

describe('invitationsFlow', () => {
  it('shows only pending invitations and cancels one', async () => {
    // Arrange
    const client = fakeClient()
    const rows = [
      { id: 'i1', email: 'a@a.test', role: 'member', status: 'pending', expiresAt: '2030-01-01' },
      { id: 'i2', email: 'b@a.test', role: 'member', status: 'accepted', expiresAt: '2030-01-01' },
      { id: 'i3', email: 'c@a.test', role: 'admin', status: 'pending', expiresAt: 'garbage' },
    ]
    client.reply('/organization/list-invitations', ok(rows))
    const flow = invitationsFlow(client, { organizationId: 'o1' })
    await flow.load()
    // Act
    await flow.cancel('i1')
    // Assert
    const items = flow.get().items
    expect(items.map((item) => item.id)).toEqual(['i1', 'i3'])
    expect(items[1]?.expiresAt).toBeNull()
    expect(client.requests[1]?.body).toEqual({ invitationId: 'i1' })
    expect(flow.get().notice).toBe('notices.invitationCanceled')
  })

  it('reports a list error', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/list-invitations', fail('PERMISSION_DENIED', 403))
    client.reply('/organization/list-members', fail('PERMISSION_DENIED', 403))
    // Act
    const invitations = invitationsFlow(client)
    const members = membersFlow(client)
    await invitations.load()
    await members.load()
    // Assert
    expect(invitations.get().error?.message).toBe('errors.permissionDenied')
    expect(members.get().status).toBe('error')
  })
})

describe('inviteMemberFlow', () => {
  it('sends a lowercased email with an allowed role and empties the email', async () => {
    // Arrange
    const client = fakeClient()
    const flow = inviteMemberFlow(client, { organizationId: 'o1', roles: ['viewer', 'editor'] })
    flow.setField('email', ' New@Example.TEST ')
    flow.setField('role', 'editor')
    // Act
    const sent = await flow.submit()
    // Assert
    expect(flow.roles).toEqual(['viewer', 'editor'])
    expect(sent).toBe(true)
    expect(client.requests[0]?.body).toEqual({
      organizationId: 'o1',
      email: 'new@example.test',
      role: 'editor',
    })
    expect(flow.get().values.email).toBe('')
    expect(flow.get().notice).toBe('notices.invitationSent')
  })

  it('refuses an unknown role or bad email and maps already-invited', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/invite-member', fail('ALREADY_INVITED', 409))
    const flow = inviteMemberFlow(client)
    flow.setField('email', 'nope')
    flow.setField('role', 'root')
    // Act
    await flow.submit()
    const errors = flow.get().fieldErrors
    flow.setField('email', 'a@a.test')
    flow.setField('role', 'admin')
    await flow.submit()
    // Assert
    expect(errors).toMatchObject({ email: 'fields.invalidEmail', role: 'fields.invalidRole' })
    expect(client.requests).toHaveLength(1)
    expect(flow.get().error?.message).toBe('errors.alreadyInvited')
  })
})
