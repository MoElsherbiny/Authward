import { describe, expect, it } from 'vitest'
import { orgAuth } from '../fixtures/org'

type Json = Record<string, unknown>

describe('organization: two tenants', () => {
  async function twoTenants() {
    const setup = orgAuth()
    const ada = await setup.person('Ada')
    const bob = await setup.person('Bob')
    const acme = await setup.createOrg(ada.browser, 'Acme')
    const globex = await setup.createOrg(bob.browser, 'Globex')
    return { ...setup, ada, bob, acme, globex }
  }

  it('creates an organization with the creator as owner and opens it', async () => {
    // Arrange
    const { ada, acme } = await twoTenants()

    // Act
    const member = await ada.browser.json<{ role: string; organizationId: string }>(
      '/organization/get-active-member',
    )
    const list = await ada.browser.json<{ items: { id: string }[] }>('/organization/list')

    // Assert
    expect(member.data).toMatchObject({ role: 'owner', organizationId: acme })
    expect(list.data.items.map((org) => org.id)).toEqual([acme])
  })

  it.each([
    ['/organization/update', (id: string) => ({ organizationId: id, data: { name: 'Pwned' } })],
    ['/organization/delete', (id: string) => ({ organizationId: id })],
    [
      '/organization/invite-member',
      (id: string) => ({ organizationId: id, email: 'x@example.com', role: 'member' }),
    ],
    ['/organization/leave', (id: string) => ({ organizationId: id })],
    ['/organization/set-active', (id: string) => ({ organizationId: id })],
    ['/organization/create-team', (id: string) => ({ organizationId: id, name: 'Spies' })],
    [
      '/organization/create-role',
      (id: string) => ({ organizationId: id, role: 'spy', permission: {} }),
    ],
    [
      '/organization/has-permission',
      (id: string) => ({ organizationId: id, permission: 'organization:update' }),
    ],
  ])('a member of another organization gets not found from %s', async (path, body) => {
    // Arrange
    const { bob, acme } = await twoTenants()

    // Act
    const response = await bob.browser.json<{ code: string }>(path, { body: body(acme) })

    // Assert
    expect(response.status).toBe(404)
    expect(response.data.code).toMatch(/NOT_FOUND/)
  })

  it.each([
    '/organization/list-members',
    '/organization/list-invitations',
    '/organization/list-teams',
    '/organization/list-roles',
    '/organization/get-full-organization',
  ])('reading %s of another organization reveals nothing', async (path) => {
    // Arrange
    const { bob, acme } = await twoTenants()

    // Act
    const response = await bob.browser.json<{ code: string }>(`${path}?organizationId=${acme}`)

    // Assert
    expect(response.status).toBe(404)
  })

  it('cannot remove or promote a member of another organization by member id', async () => {
    // Arrange
    const { ada, bob, globex, join } = await twoTenants()
    const carol = await join(bob.browser, globex, 'Carol')
    const members = await bob.browser.json<{ items: { id: string; userId: string }[] }>(
      `/organization/list-members?organizationId=${globex}`,
    )
    const carolMember = members.data.items.find((m) => m.userId === carol.id)?.id

    // Act
    const removed = await ada.browser.json<Json>('/organization/remove-member', {
      body: { memberIdOrEmail: carolMember },
    })
    const promoted = await ada.browser.json<Json>('/organization/update-member-role', {
      body: { memberId: carolMember, role: 'owner' },
    })

    // Assert
    expect(removed.status).toBe(404)
    expect(promoted.status).toBe(404)
    const after = await bob.browser.json<{ items: unknown[] }>(
      `/organization/list-members?organizationId=${globex}`,
    )
    expect(after.data.items).toHaveLength(2)
  })

  it('cannot accept, read or cancel an invitation meant for someone else', async () => {
    // Arrange
    const { ada, bob, acme } = await twoTenants()
    const invited = await ada.browser.json<{ id: string }>('/organization/invite-member', {
      body: { organizationId: acme, email: 'carol@example.com', role: 'member' },
    })

    // Act
    const accepted = await bob.browser.json<Json>('/organization/accept-invitation', {
      body: { invitationId: invited.data.id },
    })
    const read = await bob.browser.json<Json>(
      `/organization/get-invitation?invitationId=${invited.data.id}`,
    )
    const cancelled = await bob.browser.json<Json>('/organization/cancel-invitation', {
      body: { invitationId: invited.data.id },
    })

    // Assert
    expect([accepted.status, read.status, cancelled.status]).toEqual([404, 404, 404])
  })

  it('switches between organizations a person belongs to', async () => {
    // Arrange
    const { ada, bob, globex, join, acme } = await twoTenants()
    const invited = await bob.browser.json<{ id: string }>('/organization/invite-member', {
      body: { organizationId: globex, email: ada.email, role: 'admin' },
    })
    await ada.browser.json('/organization/accept-invitation', {
      body: { invitationId: invited.data.id },
    })
    void join

    // Act
    await ada.browser.json('/organization/set-active', { body: { organizationId: acme } })
    const first = await ada.browser.json<{ role: string }>('/organization/get-active-member')
    await ada.browser.json('/organization/set-active', { body: { organizationId: globex } })
    const second = await ada.browser.json<{ role: string }>('/organization/get-active-member')

    // Assert
    expect([first.data.role, second.data.role]).toEqual(['owner', 'admin'])
  })
})
