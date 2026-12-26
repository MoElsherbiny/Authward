import { describe, expect, it } from 'vitest'
import { hasPermission } from '../../src/access/access'
import { defaultRoles, defaultStatements } from '../../src/access/defaults'
import { orgAuth } from '../fixtures/org'

type Json = Record<string, unknown>

const pairs = Object.entries(defaultStatements).flatMap(([resource, actions]) =>
  actions.map((action): `${string}:${string}` => `${resource}:${action}`),
)

describe('organization: permissions', () => {
  async function withRoles() {
    const setup = orgAuth()
    const owner = await setup.person('Ada')
    const organizationId = await setup.createOrg(owner.browser, 'Acme')
    const admin = await setup.join(owner.browser, organizationId, 'Bob', 'admin')
    const member = await setup.join(owner.browser, organizationId, 'Carol', 'member')
    return {
      ...setup,
      organizationId,
      browsers: { owner: owner.browser, admin: admin.browser, member: member.browser },
      admin,
      member,
    }
  }

  it('gives the same answer on the server and in the browser for every built-in role', async () => {
    // Arrange
    const { browsers, organizationId } = await withRoles()

    for (const role of ['owner', 'admin', 'member'] as const)
      for (const permission of pairs) {
        // Act
        const server = await browsers[role].json<{ success: boolean }>(
          '/organization/has-permission',
          {
            body: { organizationId, permission },
          },
        )
        const client = hasPermission({ roles: role, permission, roleMap: defaultRoles })

        // Assert
        expect({ role, permission, allowed: server.data.success }).toEqual({
          role,
          permission,
          allowed: client,
        })
      }
  })

  it('lets a member read but not invite, and an admin invite but not delete', async () => {
    // Arrange
    const { browsers, organizationId } = await withRoles()

    // Act
    const memberInvite = await browsers.member.json<Json>('/organization/invite-member', {
      body: { organizationId, email: 'dan@example.com', role: 'member' },
    })
    const memberList = await browsers.member.json<{ items: unknown[] }>(
      `/organization/list-members?organizationId=${organizationId}`,
    )
    const adminInvite = await browsers.admin.json<Json>('/organization/invite-member', {
      body: { organizationId, email: 'dan@example.com', role: 'member' },
    })
    const adminDelete = await browsers.admin.json<Json>('/organization/delete', {
      body: { organizationId },
    })

    // Assert
    expect(memberInvite.status).toBe(403)
    expect(memberList.data.items).toHaveLength(3)
    expect(adminInvite.status).toBe(200)
    expect(adminDelete.status).toBe(403)
  })

  it('keeps owners safe from admins and always keeps one owner', async () => {
    // Arrange
    const { browsers, organizationId, admin } = await withRoles()
    const list = await browsers.owner.json<{
      items: { id: string; role: string; userId: string }[]
    }>(`/organization/list-members?organizationId=${organizationId}`)
    const ownerMember = list.data.items.find((m) => m.role === 'owner')?.id
    const adminMember = list.data.items.find((m) => m.userId === admin.id)?.id

    // Act
    const demoteOwner = await browsers.admin.json<Json>('/organization/update-member-role', {
      body: { organizationId, memberId: ownerMember, role: 'member' },
    })
    const selfPromote = await browsers.admin.json<Json>('/organization/update-member-role', {
      body: { organizationId, memberId: adminMember, role: 'owner' },
    })
    const lastOwnerLeaves = await browsers.owner.json<{ code: string }>('/organization/leave', {
      body: { organizationId },
    })
    const lastOwnerDemoted = await browsers.owner.json<{ code: string }>(
      '/organization/update-member-role',
      {
        body: { organizationId, memberId: ownerMember, role: 'admin' },
      },
    )

    // Assert
    expect(demoteOwner.status).toBe(403)
    expect(selfPromote.status).toBe(403)
    expect(lastOwnerLeaves.data.code).toBe('LAST_OWNER')
    expect(lastOwnerDemoted.data.code).toBe('LAST_OWNER')
  })

  it('makes custom roles that grant no more than their creator holds', async () => {
    // Arrange
    const { browsers, organizationId, join } = await withRoles()

    // Act
    const escalating = await browsers.admin.json<{ code: string }>('/organization/create-role', {
      body: { organizationId, role: 'god', permission: { organization: ['delete'] } },
    })
    const unknown = await browsers.admin.json<{ code: string }>('/organization/create-role', {
      body: { organizationId, role: 'odd', permission: { rocket: ['launch'] } },
    })
    const builtIn = await browsers.admin.json<{ code: string }>('/organization/create-role', {
      body: { organizationId, role: 'owner', permission: {} },
    })
    const recruiter = await browsers.admin.json<Json>('/organization/create-role', {
      body: { organizationId, role: 'recruiter', permission: { invitation: ['create'] } },
    })
    const dan = await join(browsers.owner, organizationId, 'Dan', 'recruiter')
    const danInvites = await dan.browser.json<Json>('/organization/invite-member', {
      body: { organizationId, email: 'eve@example.com', role: 'member' },
    })
    const inUse = await browsers.owner.json<{ code: string }>('/organization/delete-role', {
      body: { organizationId, role: 'recruiter' },
    })
    const roles = await browsers.member.json<{ builtIn: string[]; custom: { role: string }[] }>(
      `/organization/list-roles?organizationId=${organizationId}`,
    )

    // Assert
    expect(escalating.status).toBe(403)
    expect(unknown.data.code).toBe('VALIDATION_ERROR')
    expect(builtIn.data.code).toBe('ROLE_NAME_TAKEN')
    expect(recruiter.status).toBe(200)
    expect(danInvites.status).toBe(200)
    expect(inUse.data.code).toBe('ROLE_IN_USE')
    expect(roles.data.custom.map((r) => r.role)).toEqual(['recruiter'])
  })

  it('invites only with roles that exist, and only owners invite owners', async () => {
    // Arrange
    const { browsers, organizationId } = await withRoles()

    // Act
    const missing = await browsers.admin.json<{ code: string }>('/organization/invite-member', {
      body: { organizationId, email: 'dan@example.com', role: 'wizard' },
    })
    const ownerByAdmin = await browsers.admin.json<Json>('/organization/invite-member', {
      body: { organizationId, email: 'dan@example.com', role: 'owner' },
    })
    const ownerByOwner = await browsers.owner.json<Json>('/organization/invite-member', {
      body: { organizationId, email: 'dan@example.com', role: 'owner' },
    })

    // Assert
    expect(missing.data.code).toBe('ROLE_NOT_FOUND')
    expect(ownerByAdmin.status).toBe(403)
    expect(ownerByOwner.status).toBe(200)
  })

  it('deletes the organization for an owner only, with everything in it', async () => {
    // Arrange
    const { browsers, organizationId, auth } = await withRoles()

    // Act
    const deleted = await browsers.owner.json<Json>('/organization/delete', {
      body: { organizationId },
    })
    const store = (await auth.$context).store
    const leftovers = await store.count('member', [
      { field: 'organizationId', value: organizationId },
    ])
    const active = await browsers.owner.json<Json | null>('/organization/get-active-member')

    // Assert
    expect(deleted.status).toBe(200)
    expect(leftovers).toBe(0)
    expect(active.status).toBe(400)
  })
})
