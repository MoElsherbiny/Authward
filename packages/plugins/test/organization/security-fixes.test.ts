import { describe, expect, it } from 'vitest'
import { invitationEmail } from '../../src/organization/email'
import { orgAuth } from '../fixtures/org'

type Code = { code?: string }
type Session = { session?: { activeOrganizationId?: string | null } }

describe('organization security: invitation acceptance and role hierarchy', () => {
  it('does not set activeOrganizationId when acceptInvitation fails org security settings', async () => {
    // Arrange
    const setup = orgAuth()
    const ada = await setup.person('Ada', { headers: { 'x-real-ip': '10.0.0.5' } })
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    const bob = await setup.person('Bob')
    const invite = await ada.browser.json<{ id: string }>('/organization/invite-member', {
      body: { organizationId, email: bob.email, role: 'member' },
    })
    await setup.auth.api.setOrganizationSettings({
      body: { organizationId, settings: { requireTwoFactor: true } },
    })

    // Act
    const accepted = await bob.browser.json('/organization/accept-invitation', {
      body: { invitationId: invite.data.id },
    })
    const session = await bob.browser.json<Session>('/get-session')

    // Assert
    expect(accepted.status).toBe(200)
    expect(session.data.session?.activeOrganizationId ?? null).toBeNull()
  })

  it('does not set activeOrganizationId when acceptInvitation fails IP allowlist', async () => {
    // Arrange
    const setup = orgAuth()
    const ada = await setup.person('Ada', { headers: { 'x-real-ip': '10.0.0.5' } })
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    const bob = await setup.person('Bob', { headers: { 'x-real-ip': '203.0.113.9' } })
    const invite = await ada.browser.json<{ id: string }>('/organization/invite-member', {
      body: { organizationId, email: bob.email, role: 'member' },
    })
    await ada.browser.json('/organization/update', {
      body: { organizationId, data: { settings: { ipAllowList: ['10.0.0.0/8'] } } },
    })

    // Act
    const accepted = await bob.browser.json('/organization/accept-invitation', {
      body: { invitationId: invite.data.id },
    })
    const session = await bob.browser.json<Session>('/get-session')

    // Assert
    expect(accepted.status).toBe(200)
    expect(session.data.session?.activeOrganizationId ?? null).toBeNull()
  })

  it('forbids a non-manager team lead from demoting or removing other leads or org managers', async () => {
    // Arrange
    const setup = orgAuth()
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    const bob = await setup.join(ada.browser, organizationId, 'Bob', 'member')
    const carol = await setup.join(ada.browser, organizationId, 'Carol', 'member')
    const dan = await setup.join(ada.browser, organizationId, 'Dan', 'member')
    const team = await ada.browser.json<{ id: string }>('/organization/create-team', {
      body: { organizationId, name: 'Core' },
    })
    const teamId = team.data.id
    await ada.browser.json('/organization/add-team-member', {
      body: { teamId, userId: ada.id, role: 'member' },
    })
    await ada.browser.json('/organization/add-team-member', {
      body: { teamId, userId: bob.id, role: 'lead' },
    })
    await ada.browser.json('/organization/add-team-member', {
      body: { teamId, userId: carol.id, role: 'lead' },
    })
    await ada.browser.json('/organization/add-team-member', {
      body: { teamId, userId: dan.id, role: 'member' },
    })

    // Act
    const demoteLead = await bob.browser.json<Code>('/organization/add-team-member', {
      body: { teamId, userId: carol.id, role: 'member' },
    })
    const removeLead = await bob.browser.json<Code>('/organization/remove-team-member', {
      body: { teamId, userId: carol.id },
    })
    const removeOwner = await bob.browser.json<Code>('/organization/remove-team-member', {
      body: { teamId, userId: ada.id },
    })
    const removeMember = await bob.browser.json('/organization/remove-team-member', {
      body: { teamId, userId: dan.id },
    })

    // Assert
    expect([demoteLead.status, removeLead.status, removeOwner.status]).toEqual([403, 403, 403])
    expect(removeMember.status).toBe(200)
  })

  it('enforces role hierarchy when canceling or resending pending owner invitations', async () => {
    // Arrange
    const setup = orgAuth()
    const owner = await setup.person('Ada')
    const organizationId = await setup.createOrg(owner.browser, 'Acme')
    const admin = await setup.join(owner.browser, organizationId, 'Bob', 'admin')
    const invite = await owner.browser.json<{ id: string }>('/organization/invite-member', {
      body: { organizationId, email: 'carol@example.com', role: 'owner' },
    })

    // Act
    const cancelByAdmin = await admin.browser.json<Code>('/organization/cancel-invitation', {
      body: { invitationId: invite.data.id },
    })
    const resendByAdmin = await admin.browser.json<Code>('/organization/invite-member', {
      body: { organizationId, email: 'carol@example.com', role: 'member', resend: true },
    })
    const cancelByOwner = await owner.browser.json('/organization/cancel-invitation', {
      body: { invitationId: invite.data.id },
    })

    // Assert
    expect([cancelByAdmin.status, resendByAdmin.status]).toEqual([403, 403])
    expect(cancelByOwner.status).toBe(200)
  })

  it('strips CR/LF/NUL from invitationEmail subject and rejects control chars in names', async () => {
    // Arrange
    const email = invitationEmail(
      {
        id: 'i1',
        email: 'bob@example.com',
        role: 'member',
        organization: { name: 'Acme\r\nBcc: evil@attacker.com\0' } as never,
        inviter: { name: 'Ada\r\nSubject: Fake', email: 'ada@example.com' },
        url: 'https://app.test/accept?invitationId=i1',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
      { appName: 'App\nEvil' },
    )
    const setup = orgAuth()
    const ada = await setup.person('Ada')
    const orgId = await setup.createOrg(ada.browser, 'Clean')

    // Act
    const badOrg = await ada.browser.json<Code>('/organization/create', {
      body: { name: 'Evil\r\nBcc: x', slug: 'evil-crlf' },
    })
    const badTeam = await ada.browser.json<Code>('/organization/create-team', {
      body: { organizationId: orgId, name: 'Team\nInject' },
    })

    // Assert
    expect(email.subject.includes('\r')).toBe(false)
    expect(email.subject.includes('\n')).toBe(false)
    expect(email.subject.includes('\0')).toBe(false)
    expect([badOrg.status, badTeam.status]).toEqual([400, 400])
    expect([badOrg.data.code, badTeam.data.code]).toEqual(['VALIDATION_ERROR', 'VALIDATION_ERROR'])
  })
})
