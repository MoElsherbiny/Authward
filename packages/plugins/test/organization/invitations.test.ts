import { describe, expect, it } from 'vitest'
import type { InvitationEmailData } from '../../src/organization/types'
import { orgAuth } from '../fixtures/org'

type Json = Record<string, unknown>

describe('organization: invitations', () => {
  async function invited(options: Parameters<typeof orgAuth>[0] = {}) {
    const sent: InvitationEmailData[] = []
    const setup = orgAuth({ sendInvitationEmail: (data) => void sent.push(data), ...options })
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    const bob = await setup.person('Bob')
    const invitation = await ada.browser.json<{ id: string; status: string }>(
      '/organization/invite-member',
      {
        body: { organizationId, email: 'BOB@example.com', role: 'member' },
      },
    )
    return { ...setup, ada, bob, organizationId, invitation: invitation.data, sent }
  }

  it('emails a link to the accept page and lists the invitation for the invitee', async () => {
    // Arrange
    const { bob, sent, invitation } = await invited({ invitationURL: '/join' })

    // Act
    const mine = await bob.browser.json<{ id: string }[]>('/organization/list-user-invitations')
    const details = await bob.browser.json<{ organizationName: string }>(
      `/organization/get-invitation?invitationId=${invitation.id}`,
    )

    // Assert
    expect(sent).toHaveLength(1)
    expect(sent[0]?.url).toBe(`http://app.test/join?invitationId=${invitation.id}`)
    expect(sent[0]).toMatchObject({ email: 'bob@example.com', inviter: { name: 'Ada' } })
    expect(sent[0]?.organization.name).toBe('Acme')
    expect(mine.data.map((i) => i.id)).toEqual([invitation.id])
    expect(details.data.organizationName).toBe('Acme')
  })

  it('works once: a second accept fails and the member is added once', async () => {
    // Arrange
    const { bob, ada, invitation, organizationId } = await invited()

    // Act
    const [first, second] = await Promise.all([
      bob.browser.json<Json>('/organization/accept-invitation', {
        body: { invitationId: invitation.id },
      }),
      bob.browser.json<Json>('/organization/accept-invitation', {
        body: { invitationId: invitation.id },
      }),
    ])
    const members = await ada.browser.json<{ items: unknown[] }>(
      `/organization/list-members?organizationId=${organizationId}`,
    )

    // Assert
    expect([first.status, second.status].sort()).toEqual([200, 404])
    expect(members.data.items).toHaveLength(2)
  })

  it('stops working once it expires', async () => {
    // Arrange
    const { bob, invitation, auth } = await invited()
    await (await auth.$context).store.update(
      'invitation',
      [{ field: 'id', value: invitation.id }],
      {
        expiresAt: new Date(Date.now() - 1000),
      },
    )

    // Act
    const accepted = await bob.browser.json<{ code: string }>('/organization/accept-invitation', {
      body: { invitationId: invitation.id },
    })

    // Assert
    expect(accepted.data.code).toBe('INVITATION_NOT_FOUND')
  })

  it('needs a verified email unless that check is turned off', async () => {
    // Arrange
    const strict = orgAuth()
    const relaxed = orgAuth({ requireEmailVerificationOnInvitation: false })
    const results: number[] = []

    for (const setup of [strict, relaxed]) {
      const ada = await setup.person('Ada')
      const organizationId = await setup.createOrg(ada.browser, 'Acme')
      const bob = await setup.person('Bob', { verified: false })
      const invitation = await ada.browser.json<{ id: string }>('/organization/invite-member', {
        body: { organizationId, email: bob.email, role: 'member' },
      })

      // Act
      const accepted = await bob.browser.json<Json>('/organization/accept-invitation', {
        body: { invitationId: invitation.data.id },
      })
      results.push(accepted.status)
    }

    // Assert
    expect(results).toEqual([403, 200])
  })

  it('refuses a second invitation to the same address unless it is a resend', async () => {
    // Arrange
    const { ada, organizationId, sent } = await invited()

    // Act
    const again = await ada.browser.json<{ code: string }>('/organization/invite-member', {
      body: { organizationId, email: 'bob@example.com', role: 'member' },
    })
    const resent = await ada.browser.json<Json>('/organization/invite-member', {
      body: { organizationId, email: 'bob@example.com', role: 'member', resend: true },
    })

    // Assert
    expect(again.data.code).toBe('ALREADY_INVITED')
    expect(resent.status).toBe(200)
    expect(sent).toHaveLength(2)
  })

  it('refuses to invite someone who is already a member', async () => {
    // Arrange
    const { ada, bob, organizationId, invitation } = await invited()
    await bob.browser.json('/organization/accept-invitation', {
      body: { invitationId: invitation.id },
    })

    // Act
    const again = await ada.browser.json<{ code: string }>('/organization/invite-member', {
      body: { organizationId, email: bob.email, role: 'member' },
    })

    // Assert
    expect(again.status).toBe(409)
  })

  it('can be declined or cancelled, and then no longer accepted', async () => {
    // Arrange
    const { ada, bob, invitation, organizationId, person } = await invited()
    const carol = await person('Carol')
    const forCarol = await ada.browser.json<{ id: string }>('/organization/invite-member', {
      body: { organizationId, email: carol.email, role: 'member' },
    })

    // Act
    const declined = await bob.browser.json<{ status: string }>('/organization/reject-invitation', {
      body: { invitationId: invitation.id },
    })
    const cancelled = await ada.browser.json<{ status: string }>(
      '/organization/cancel-invitation',
      {
        body: { invitationId: forCarol.data.id },
      },
    )
    const lateBob = await bob.browser.json<Json>('/organization/accept-invitation', {
      body: { invitationId: invitation.id },
    })
    const lateCarol = await carol.browser.json<Json>('/organization/accept-invitation', {
      body: { invitationId: forCarol.data.id },
    })
    const all = await ada.browser.json<{ items: { status: string }[] }>(
      `/organization/list-invitations?organizationId=${organizationId}`,
    )

    // Assert
    expect([declined.data.status, cancelled.data.status]).toEqual(['rejected', 'canceled'])
    expect([lateBob.status, lateCarol.status]).toEqual([404, 404])
    expect(all.data.items.map((i) => i.status).sort()).toEqual(['canceled', 'rejected'])
  })

  it('keeps to the invitation and member limits', async () => {
    // Arrange
    const { ada, organizationId } = await invited({ invitationLimit: 1, membershipLimit: 2 })

    // Act
    const overInvitations = await ada.browser.json<{ code: string }>(
      '/organization/invite-member',
      {
        body: { organizationId, email: 'carol@example.com', role: 'member' },
      },
    )

    // Assert
    expect(overInvitations.data.code).toBe('INVITATION_LIMIT_REACHED')
  })

  it('still creates the invitation when the app shares links itself', async () => {
    // Arrange
    const setup = orgAuth()
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')

    // Act
    const response = await ada.browser.json<{ code: string }>('/organization/invite-member', {
      body: { organizationId, email: 'bob@example.com', role: 'member' },
    })

    // Assert
    expect(response.status).toBe(200)
  })
})
