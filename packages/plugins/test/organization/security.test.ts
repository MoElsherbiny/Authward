import { describe, expect, it } from 'vitest'
import { PASSWORD } from '../fixtures/harness'
import { orgAuth } from '../fixtures/org'

type Json = Record<string, unknown>

describe('organization: security settings', () => {
  async function office(options: Parameters<typeof orgAuth>[1] = {}) {
    const setup = orgAuth({}, options)
    const ada = await setup.person('Ada', { headers: { 'x-real-ip': '10.0.0.5' } })
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    return { ...setup, ada, organizationId }
  }

  it('refuses settings that would lock the person saving them out', async () => {
    // Arrange
    const { ada, organizationId } = await office()

    // Act
    const elsewhere = await ada.browser.json<{ message: string }>('/organization/update', {
      body: { organizationId, data: { settings: { ipAllowList: ['192.168.0.0/16'] } } },
    })
    const twoFactor = await ada.browser.json<Json>('/organization/update', {
      body: { organizationId, data: { settings: { requireTwoFactor: true } } },
    })
    const bad = await ada.browser.json<{ code: string }>('/organization/update', {
      body: { organizationId, data: { settings: { ipAllowList: ['not-an-ip'] } } },
    })
    const ok = await ada.browser.json<Json>('/organization/update', {
      body: { organizationId, data: { settings: { ipAllowList: ['10.0.0.0/8'] } } },
    })

    // Assert
    expect(elsewhere.status).toBe(400)
    expect(elsewhere.data.message).toMatch(/lock you out/)
    expect(twoFactor.status).toBe(400)
    expect(bad.data.code).toBe('VALIDATION_ERROR')
    expect(ok.status).toBe(200)
  })

  it('lets members in only from allowed addresses', async () => {
    // Arrange
    const { ada, organizationId, join } = await office()
    const bob = await join(ada.browser, organizationId, 'Bob')
    await ada.browser.json('/organization/update', {
      body: { organizationId, data: { settings: { ipAllowList: ['10.0.0.0/8'] } } },
    })

    // Act
    const outside = await bob.browser.json<{ code: string }>(
      `/organization/list-members?organizationId=${organizationId}`,
    )
    bob.browser.headers['x-real-ip'] = '10.1.2.3'
    const inside = await bob.browser.json<{ items: unknown[] }>(
      `/organization/list-members?organizationId=${organizationId}`,
    )

    // Assert
    expect(outside.data.code).toBe('ORGANIZATION_IP_NOT_ALLOWED')
    expect(inside.data.items).toHaveLength(2)
  })

  it('can require two-factor sign-in, set from the server', async () => {
    // Arrange
    const { ada, organizationId, auth } = await office()

    // Act
    await auth.api.setOrganizationSettings({
      body: { organizationId, settings: { requireTwoFactor: true } },
    })
    const response = await ada.browser.json<{ code: string }>('/organization/get-active-member')

    // Assert
    expect(response.data.code).toBe('ORGANIZATION_TWO_FACTOR_REQUIRED')
  })

  it('can refuse sessions older than a limit', async () => {
    // Arrange
    const { ada, organizationId, auth } = await office()
    await auth.api.setOrganizationSettings({
      body: { organizationId, settings: { maxSessionAge: 3600 } },
    })
    const fresh = await ada.browser.json<Json>('/organization/get-active-member')
    const store = (await auth.$context).store
    await store.updateMany('session', [], { createdAt: new Date(Date.now() - 7_200_000) })

    // Act
    const stale = await ada.browser.json<{ code: string }>('/organization/get-active-member')

    // Assert
    expect(fresh.status).toBe(200)
    expect(stale.data.code).toBe('ORGANIZATION_SESSION_TOO_OLD')
  })
})

describe('organization: auto-join and clean-up', () => {
  it('adds people with a verified email at the domain when they sign in', async () => {
    // Arrange
    const setup = orgAuth({ autoJoinRole: 'admin' })
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    await setup.auth.api.setOrganizationSettings({
      body: { organizationId, autoJoinDomain: 'example.com' },
    })
    const bob = await setup.person('Bob')
    const carol = await setup.person('Carol', { verified: false })

    // Act
    for (const person of [bob, carol])
      await person.browser.call('/sign-in/email', {
        body: { email: person.email, password: PASSWORD },
      })
    const members = await ada.browser.json<{ items: { userId: string; role: string }[] }>(
      `/organization/list-members?organizationId=${organizationId}`,
    )

    // Assert
    expect(members.data.items.find((m) => m.userId === bob.id)?.role).toBe('admin')
    expect(members.data.items.some((m) => m.userId === carol.id)).toBe(false)
  })

  it('does not auto-join twice or past the member limit', async () => {
    // Arrange
    const setup = orgAuth({ membershipLimit: 2 })
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    await setup.auth.api.setOrganizationSettings({
      body: { organizationId, autoJoinDomain: 'example.com' },
    })
    const bob = await setup.person('Bob')
    const carol = await setup.person('Carol')

    // Act
    for (const person of [bob, bob, carol])
      await person.browser.call('/sign-in/email', {
        body: { email: person.email, password: PASSWORD },
      })
    const members = await ada.browser.json<{ items: unknown[] }>(
      `/organization/list-members?organizationId=${organizationId}`,
    )

    // Assert
    expect(members.data.items).toHaveLength(2)
  })

  it('forgets the open organization on sign-out and memberships when the user is deleted', async () => {
    // Arrange
    const setup = orgAuth({}, { user: { deleteUser: { enabled: true } } })
    const ada = await setup.person('Ada')
    const organizationId = await setup.createOrg(ada.browser, 'Acme')
    const bob = await setup.join(ada.browser, organizationId, 'Bob')
    const store = (await setup.auth.$context).store

    // Act
    await ada.browser.call('/sign-out', { post: true })
    const activeAfterSignOut = await store.count('activeOrganization', [
      { field: 'userId', value: ada.id },
    ])
    await bob.browser.json('/delete-user', { body: { password: PASSWORD } })
    const bobMembers = await store.count('member', [{ field: 'userId', value: bob.id }])

    // Assert
    expect(activeAfterSignOut).toBe(0)
    expect(bobMembers).toBe(0)
  })
})
