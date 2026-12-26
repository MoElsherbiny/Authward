import { emitEvent } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { orgAuth } from '../fixtures/org'

type Json = Record<string, unknown>

describe('organization: creating and changing', () => {
  it('follows the rules on who may create and how many', async () => {
    // Arrange
    const closed = orgAuth({
      allowUserToCreateOrganization: (user) => user.email.startsWith('ada'),
    })
    const limited = orgAuth({ organizationLimit: 1 })
    const ada = await closed.person('Ada')
    const bob = await closed.person('Bob')
    const carol = await limited.person('Carol')
    await limited.createOrg(carol.browser, 'One')

    // Act
    const allowed = await ada.browser.json<Json>('/organization/create', {
      body: { name: 'Alpha', slug: 'alpha' },
    })
    const refused = await bob.browser.json<{ code: string }>('/organization/create', {
      body: { name: 'Beta', slug: 'beta' },
    })
    const overLimit = await carol.browser.json<{ code: string }>('/organization/create', {
      body: { name: 'Two', slug: 'two' },
    })

    // Assert
    expect(allowed.status).toBe(200)
    expect(refused.data.code).toBe('PERMISSION_DENIED')
    expect(overLimit.data.code).toBe('ORGANIZATION_LIMIT_REACHED')
  })

  it('keeps slugs unique and well formed', async () => {
    // Arrange
    const setup = orgAuth()
    const ada = await setup.person('Ada')
    const bob = await setup.person('Bob')
    await setup.createOrg(ada.browser, 'Acme')
    const globex = await setup.createOrg(bob.browser, 'Globex')

    // Act
    const taken = await bob.browser.json<{ code: string }>('/organization/create', {
      body: { name: 'Acme 2', slug: 'acme' },
    })
    const badSlug = await bob.browser.json<{ code: string }>('/organization/create', {
      body: { name: 'Bad', slug: '../Admin' },
    })
    const renameTaken = await bob.browser.json<{ code: string }>('/organization/update', {
      body: { organizationId: globex, data: { slug: 'acme' } },
    })
    const check = await bob.browser.json<{ available: boolean }>('/organization/check-slug', {
      body: { slug: 'acme' },
    })
    const free = await bob.browser.json<{ available: boolean }>('/organization/check-slug', {
      body: { slug: 'initech' },
    })
    const renamed = await bob.browser.json<{ name: string; slug: string }>('/organization/update', {
      body: { organizationId: globex, data: { name: 'Globex Corp', slug: 'globex-corp' } },
    })

    // Assert
    expect(taken.data.code).toBe('SLUG_TAKEN')
    expect(badSlug.data.code).toBe('VALIDATION_ERROR')
    expect(renameTaken.data.code).toBe('SLUG_TAKEN')
    expect([check.data.available, free.data.available]).toEqual([false, true])
    expect(renamed.data).toMatchObject({ name: 'Globex Corp', slug: 'globex-corp' })
  })

  it('opens an organization by slug, closes it, and reads it in full', async () => {
    // Arrange
    const setup = orgAuth()
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    await ada.browser.json('/organization/invite-member', {
      body: { organizationId, email: 'bob@example.com', role: 'member' },
    })

    // Act
    const closed = await ada.browser.json<{ organization: null }>('/organization/set-active', {
      body: { organizationId: null },
    })
    const noActive = await ada.browser.json<Json>('/organization/get-active-member')
    const opened = await ada.browser.json<{ organization: { id: string } }>(
      '/organization/set-active',
      {
        body: { organizationSlug: 'acme' },
      },
    )
    const unknown = await ada.browser.json<Json>('/organization/set-active', {
      body: { organizationSlug: 'nope' },
    })
    const full = await ada.browser.json<{
      members: unknown[]
      invitations: unknown[]
      teams: unknown[]
    }>('/organization/get-full-organization?organizationSlug=acme')
    const missing = await ada.browser.json<Json>(
      '/organization/get-full-organization?organizationSlug=nope',
    )

    // Assert
    expect(closed.data.organization).toBeNull()
    expect(noActive.status).toBe(400)
    expect(opened.data.organization.id).toBe(organizationId)
    expect(unknown.status).toBe(404)
    expect([
      full.data.members.length,
      full.data.invitations.length,
      full.data.teams.length,
    ]).toEqual([1, 1, 0])
    expect(missing.status).toBe(404)
  })
})

describe('organization: members', () => {
  it('lets an admin remove a member by email and a member leave', async () => {
    // Arrange
    const setup = orgAuth()
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    const bob = await setup.join(ada.browser, organizationId, 'Bob', 'admin')
    const carol = await setup.join(ada.browser, organizationId, 'Carol')
    const dan = await setup.join(ada.browser, organizationId, 'Dan')

    // Act
    const removed = await bob.browser.json<Json>('/organization/remove-member', {
      body: { organizationId, memberIdOrEmail: carol.email.toUpperCase() },
    })
    const byMember = await dan.browser.json<Json>('/organization/remove-member', {
      body: { organizationId, memberIdOrEmail: bob.email },
    })
    const selfRemove = await dan.browser.json<Json>('/organization/remove-member', {
      body: { organizationId, memberIdOrEmail: dan.email },
    })
    const ghost = await bob.browser.json<{ code: string }>('/organization/remove-member', {
      body: { organizationId, memberIdOrEmail: 'ghost@example.com' },
    })
    const left = await bob.browser.json<Json>('/organization/leave', { body: { organizationId } })
    const members = await ada.browser.json<{ items: unknown[] }>(
      `/organization/list-members?organizationId=${organizationId}`,
    )

    // Assert
    expect([removed.status, byMember.status, selfRemove.status, left.status]).toEqual([
      200, 403, 200, 200,
    ])
    expect(ghost.data.code).toBe('MEMBER_NOT_FOUND')
    expect(members.data.items).toHaveLength(1)
  })

  it('adds members from the server only, within limits', async () => {
    // Arrange
    const setup = orgAuth({ membershipLimit: 2 })
    const ada = await setup.person('Ada')
    const bob = await setup.person('Bob')
    const carol = await setup.person('Carol')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    const add = (body: Record<string, string>) =>
      setup.auth.api
        .addMember({ body: { organizationId, role: 'member', ...body } as never })
        .then(() => 'ok')
        .catch((error: { code: string }) => error.code)

    // Act
    const results = [
      await add({ userId: bob.id }),
      await add({ userId: bob.id }),
      await add({ userId: carol.id }),
      await add({ userId: 'nobody' }),
      await add({ userId: carol.id, organizationId: 'nowhere' }),
    ]
    const overHttp = await ada.browser.call('/organization/add-member', {
      body: { organizationId, userId: carol.id, role: 'member' },
    })

    // Assert
    expect(results).toEqual([
      'ok',
      'ALREADY_MEMBER',
      'MEMBERSHIP_LIMIT_REACHED',
      'NOT_FOUND',
      'ORGANIZATION_NOT_FOUND',
    ])
    expect(overHttp.status).toBe(404)
  })

  it('auto-joins when an email is verified later', async () => {
    // Arrange
    const setup = orgAuth()
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    await setup.auth.api.setOrganizationSettings({
      body: { organizationId, autoJoinDomain: 'example.com' },
    })
    const bob = await setup.person('Bob')
    const context = await setup.auth.$context

    // Act
    await emitEvent({ context }, { type: 'email.verified', userId: bob.id })
    const members = await ada.browser.json<{ items: { userId: string }[] }>(
      `/organization/list-members?organizationId=${organizationId}`,
    )

    // Assert
    expect(members.data.items.some((m) => m.userId === bob.id)).toBe(true)
  })
})
