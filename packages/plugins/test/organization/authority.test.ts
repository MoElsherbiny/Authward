import { describe, expect, it } from 'vitest'
import { createAccessControl } from '../../src/access/access'
import { defaultRoles, defaultStatements } from '../../src/access/defaults'
import { orgAuth } from '../fixtures/org'

type Json = Record<string, unknown>
type Code = { code: string }
type Items<T> = { items: T[]; total: number }

const eq = (field: string, value: unknown) => [{ field, value }]

async function acme(options: Parameters<typeof orgAuth>[0] = {}) {
  const setup = orgAuth(options)
  const ada = await setup.person('Ada')
  const organizationId = await setup.createOrg(ada.browser, 'Acme')
  const { store } = await setup.auth.$context
  const invite = (browser: typeof ada.browser, email: string, role: string) =>
    browser.json<{ id: string } & Code>('/organization/invite-member', {
      body: { organizationId, email, role },
    })
  const createRole = (role: string, permission: Json) =>
    ada.browser.json('/organization/create-role', { body: { organizationId, role, permission } })
  return { ...setup, ada, organizationId, store, invite, createRole }
}

describe('organization: who may see what', () => {
  it('shows invitations and security settings only to people who manage them', async () => {
    // Arrange
    const { ada, auth, organizationId, join, invite } = await acme()
    const bob = await join(ada.browser, organizationId, 'Bob')
    await invite(ada.browser, 'secret@partner.test', 'admin')
    await auth.api.setOrganizationSettings({
      body: { organizationId, settings: { maxSessionAge: 9000 } },
    })
    const full = `/organization/get-full-organization?organizationId=${organizationId}`
    type Full = { invitations: Json[]; settings: Json | null; members: Json[] }

    // Act
    const list = await bob.browser.json<Code>(
      `/organization/list-invitations?organizationId=${organizationId}`,
    )
    const [forMember, forOwner] = [
      await bob.browser.json<Full>(full),
      await ada.browser.json<Full>(full),
    ]
    const own = await bob.browser.json<Items<{ settings: Json | null }>>('/organization/list')

    // Assert
    expect(list.data.code).toBe('PERMISSION_DENIED')
    expect(forMember.data).toMatchObject({ invitations: [], settings: null })
    expect(forMember.data.members).toHaveLength(2)
    expect(forOwner.data.invitations).toHaveLength(1)
    expect(forOwner.data.settings).toEqual({ maxSessionAge: 9000 })
    expect(own.data.items[0]?.settings).toBeNull()
  })

  it('never lists invitations to an unverified account, even when it may accept by link', async () => {
    // Arrange
    const { ada, person, invite } = await acme({ requireEmailVerificationOnInvitation: false })
    const invited = await invite(ada.browser, 'cto@example.com', 'admin')
    const cto = await person('Cto', { verified: false })

    // Act
    const list = await cto.browser.json<Json[]>('/organization/list-user-invitations')
    const byLink = await cto.browser.json('/organization/accept-invitation', {
      body: { invitationId: invited.data.id },
    })

    // Assert
    expect(list.data).toEqual([])
    expect(byLink.status).toBe(200)
  })
})

describe('organization: authority that ended', () => {
  it('stops the invitations of someone who was removed', async () => {
    // Arrange
    const { ada, organizationId, join, person, invite } = await acme()
    const bob = await join(ada.browser, organizationId, 'Bob', 'admin')
    const invited = await invite(bob.browser, 'alt@example.com', 'admin')
    const alt = await person('Alt')

    // Act
    await ada.browser.json('/organization/remove-member', {
      body: { organizationId, memberIdOrEmail: bob.email },
    })
    const accepted = await alt.browser.json<Code>('/organization/accept-invitation', {
      body: { invitationId: invited.data.id },
    })

    // Assert
    expect(accepted.data.code).toBe('INVITATION_NOT_FOUND')
  })

  it('stops an invitation its sender could no longer give, and keeps it pending', async () => {
    // Arrange
    const { ada, organizationId, join, person, invite, store } = await acme()
    const bob = await join(ada.browser, organizationId, 'Bob', 'admin')
    const invited = await invite(bob.browser, 'alt@example.com', 'admin')
    const alt = await person('Alt')
    const accept = () =>
      alt.browser.json<Code>('/organization/accept-invitation', {
        body: { invitationId: invited.data.id },
      })
    const setBob = (role: string) => store.update('member', eq('userId', bob.id), { role })

    // Act
    await setBob('member')
    const demoted = await accept()
    await setBob('admin')
    const restored = await accept()

    // Assert
    expect(demoted.data.code).toBe('INVITATION_NOT_FOUND')
    expect(restored.status).toBe(200)
  })

  it('keeps a role that a pending invitation still offers', async () => {
    // Arrange
    const { ada, organizationId, invite, createRole } = await acme()
    await createRole('recruiter', { invitation: ['create'] })
    const invited = await invite(ada.browser, 'x@example.com', 'recruiter')
    const remove = () =>
      ada.browser.json<Code>('/organization/delete-role', {
        body: { organizationId, role: 'recruiter' },
      })

    // Act
    const inUse = await remove()
    await ada.browser.json('/organization/cancel-invitation', {
      body: { invitationId: invited.data.id },
    })
    const free = await remove()

    // Assert
    expect(inUse.data.code).toBe('ROLE_IN_USE')
    expect(free.status).toBe(200)
  })
})

describe('organization: role hierarchy', () => {
  it('stops a limited role from removing someone stronger', async () => {
    // Arrange
    const { ada, organizationId, join, createRole } = await acme()
    await createRole('team-manager', { member: ['delete'] })
    const manager = await join(ada.browser, organizationId, 'Max', 'team-manager')
    const admin = await join(ada.browser, organizationId, 'Bob', 'admin')
    const plain = await join(ada.browser, organizationId, 'Carol')
    const remove = (email: string) =>
      manager.browser.json<Code>('/organization/remove-member', {
        body: { organizationId, memberIdOrEmail: email },
      })

    // Act
    const stronger = await remove(admin.email)
    const weaker = await remove(plain.email)

    // Assert
    expect(stronger.data.code).toBe('PERMISSION_DENIED')
    expect(weaker.status).toBe(200)
  })

  it('changes a role for everyone who holds it, within what the caller holds', async () => {
    // Arrange
    const statements = { ...defaultStatements, project: ['read', 'delete'] } as const
    const ac = createAccessControl(statements)
    const { ada, organizationId, join, createRole, events } = await acme({
      accessControl: ac,
      roles: {
        ...defaultRoles,
        owner: ac.newRole(statements),
        admin: ac.newRole({ role: ['update'], project: ['read'] }),
      },
    })
    await createRole('recruiter', { project: ['read'] })
    const bob = await join(ada.browser, organizationId, 'Bob', 'recruiter')
    const admin = await join(ada.browser, organizationId, 'Dan', 'admin')
    const update = (browser: typeof ada.browser, role: string, permission: Json) =>
      browser.json<Code>('/organization/update-role', {
        body: { organizationId, role, permission },
      })
    const mayDelete = async () =>
      (
        await bob.browser.json<{ success: boolean }>('/organization/has-permission', {
          body: { organizationId, permission: 'project:delete' },
        })
      ).data.success

    // Act
    const before = await mayDelete()
    const tooMuch = await update(admin.browser, 'recruiter', { project: ['delete'] })
    const updated = await update(ada.browser, 'recruiter', { project: ['read', 'delete'] })
    const after = await mayDelete()
    const takeAway = await update(admin.browser, 'recruiter', { project: ['read'] })
    const builtIn = await update(ada.browser, 'admin', { project: ['read'] })
    const unknown = await update(ada.browser, 'recruiter', { project: ['fly'] })

    // Assert
    expect([before, updated.status, after]).toEqual([false, 200, true])
    expect(tooMuch.data.code).toBe('PERMISSION_DENIED')
    expect(takeAway.data.code).toBe('PERMISSION_DENIED')
    expect(builtIn.data.code).toBe('ROLE_NOT_FOUND')
    expect(unknown.data.code).toBe('VALIDATION_ERROR')
    expect(events.find((event) => event.type === 'organization.role-updated')?.detail).toEqual({
      organizationId,
      role: 'recruiter',
      from: { project: ['read'] },
      to: { project: ['read', 'delete'] },
    })
  })
})
