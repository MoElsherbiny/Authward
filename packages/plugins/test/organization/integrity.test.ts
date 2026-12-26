import { emitEvent } from '@authward/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Browser, PASSWORD } from '../fixtures/harness'
import { orgAuth } from '../fixtures/org'

type Json = Record<string, unknown>
type Code = { code: string }

afterEach(() => void vi.useRealTimers())

const eq = (field: string, value: unknown) => [{ field, value }]

describe('organization: always has an owner', () => {
  it('keeps one owner when two leave at the same moment', async () => {
    // Arrange
    const { auth, person, createOrg, join } = orgAuth()
    const ada = await person('Ada')
    const organizationId = await createOrg(ada.browser, 'Acme')
    const bob = await join(ada.browser, organizationId, 'Bob', 'owner')

    // Act
    const answers = await Promise.all(
      [ada, bob].map(({ browser }) =>
        browser.json<Code>('/organization/leave', { body: { organizationId } }),
      ),
    )
    const members = await (await auth.$context).store.findMany<{ role: string }>('member')

    // Assert
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 400])
    expect(answers.find((answer) => answer.status === 400)?.data.code).toBe('LAST_OWNER')
    expect(members.map((member) => member.role)).toEqual(['owner'])
  })

  it('keeps one owner when two demote each other at the same moment', async () => {
    // Arrange
    const { auth, person, createOrg, join } = orgAuth()
    const ada = await person('Ada')
    const organizationId = await createOrg(ada.browser, 'Acme')
    const bob = await join(ada.browser, organizationId, 'Bob', 'owner')
    const { store } = await auth.$context
    const idOf = async (userId: string) =>
      (await store.findOne<{ id: string }>('member', eq('userId', userId)))?.id
    const [adaMember, bobMember] = [await idOf(ada.id), await idOf(bob.id)]
    const demote = (browser: Browser, memberId: string | undefined) =>
      browser.json('/organization/update-member-role', {
        body: { organizationId, memberId, role: 'member' },
      })

    // Act
    await Promise.all([demote(ada.browser, bobMember), demote(bob.browser, adaMember)])

    // Assert
    const roles = (await store.findMany<{ role: string }>('member')).map((member) => member.role)
    expect(roles.sort()).toEqual(['member', 'owner'])
  })

  it('refuses to delete the only owner, and names what they own', async () => {
    // Arrange
    const { auth, person, createOrg } = orgAuth({}, { user: { deleteUser: { enabled: true } } })
    const ada = await person('Ada')
    const organizationId = await createOrg(ada.browser, 'Acme')
    const remove = () =>
      ada.browser.json<Code & { issues: Json[] }>('/delete-user', { body: { password: PASSWORD } })

    // Act
    const refused = await remove()
    await ada.browser.json('/organization/delete', { body: { organizationId } })
    const allowed = await remove()

    // Assert
    expect(refused.data).toMatchObject({
      code: 'LAST_OWNER',
      issues: [{ path: ['organization', organizationId], message: 'Acme' }],
    })
    expect(allowed.status).toBe(200)
    expect(await (await auth.$context).store.count('user')).toBe(0)
  })

  it('deletes an organization with nobody else in it when asked to, never one with members', async () => {
    // Arrange
    const { auth, person, createOrg, join } = orgAuth(
      { deleteEmptyOrganizations: true },
      { user: { deleteUser: { enabled: true } } },
    )
    const ada = await person('Ada')
    const shared = await createOrg(ada.browser, 'Shared')
    await createOrg(ada.browser, 'Solo')
    const bob = await join(ada.browser, shared, 'Bob')
    const remove = () => ada.browser.json<Code>('/delete-user', { body: { password: PASSWORD } })

    // Act
    const refused = await remove()
    await auth.api.transferOwnership({ body: { organizationId: shared, userId: bob.id } })
    const allowed = await remove()

    // Assert
    expect(refused.data.code).toBe('LAST_OWNER')
    expect(allowed.status).toBe(200)
    const left = await (await auth.$context).store.findMany<{ id: string }>('organization')
    expect(left.map((organization) => organization.id)).toEqual([shared])
  })

  it('hands ownership over from the server when the owner is out of reach', async () => {
    // Arrange
    const { auth, events, person, createOrg, join } = orgAuth()
    const ada = await person('Ada')
    const organizationId = await createOrg(ada.browser, 'Acme')
    const bob = await join(ada.browser, organizationId, 'Bob')
    const outsider = await person('Eve')

    // Act
    const owner = await auth.api.transferOwnership({
      body: { organizationId, userId: bob.id, previousOwnerId: ada.id, previousOwnerRole: 'admin' },
    })
    const stranger = auth.api.transferOwnership({ body: { organizationId, userId: outsider.id } })

    // Assert
    await expect(stranger).rejects.toMatchObject({ code: 'MEMBER_NOT_FOUND' })
    expect(owner.role).toBe('owner')
    const { store } = await auth.$context
    const old = await store.findOne<{ role: string }>('member', eq('userId', ada.id))
    expect(old?.role).toBe('admin')
    expect(events.at(-1)?.type).toBe('organization.ownership-transferred')
  })
})

describe('organization: people who were removed', () => {
  it('does not bring them back by email domain until someone invites them', async () => {
    // Arrange
    const { auth, events, person, createOrg } = orgAuth({ autoJoinRole: 'admin' })
    const ada = await person('Ada')
    const organizationId = await createOrg(ada.browser, 'Acme')
    await auth.api.setOrganizationSettings({
      body: { organizationId, autoJoinDomain: 'example.com' },
    })
    const bob = await person('Bob')
    const signIn = () =>
      new Browser(auth).json('/sign-in/email', { body: { email: bob.email, password: PASSWORD } })
    const isMember = async () =>
      (await (await auth.$context).store.count('member', eq('userId', bob.id))) === 1
    await signIn()
    const joined = await isMember()

    // Act
    await ada.browser.json('/organization/remove-member', {
      body: { organizationId, memberIdOrEmail: bob.email },
    })
    await signIn()
    const afterRemoval = await isMember()
    const invited = await ada.browser.json<{ id: string }>('/organization/invite-member', {
      body: { organizationId, email: bob.email, role: 'member' },
    })
    await bob.browser.json('/organization/accept-invitation', {
      body: { invitationId: invited.data.id },
    })

    // Assert
    expect([joined, afterRemoval, await isMember()]).toEqual([true, false, true])
    expect(events.find((event) => event.type === 'organization.join-skipped')?.detail).toEqual({
      organizationId,
      via: 'auto-join',
      reason: 'removed-before',
    })
  })

  it('says so when the member limit stops an automatic join', async () => {
    // Arrange
    const { auth, events, person, createOrg } = orgAuth({ membershipLimit: 1 })
    const ada = await person('Ada')
    const organizationId = await createOrg(ada.browser, 'Acme')
    await auth.api.setOrganizationSettings({
      body: { organizationId, autoJoinDomain: 'example.com' },
    })
    const bob = await person('Bob')

    // Act
    await emitEvent({ context: await auth.$context }, { type: 'email.verified', userId: bob.id })

    // Assert
    expect(events.find((event) => event.type === 'organization.join-skipped')).toMatchObject({
      userId: bob.id,
      detail: { reason: 'member-limit' },
    })
  })
})

describe('organization: recent proof', () => {
  it('asks for a recent sign-in to delete, name an owner or loosen the rules', async () => {
    // Arrange
    const { auth, person, createOrg, join } = orgAuth()
    const ada = await person('Ada')
    const organizationId = await createOrg(ada.browser, 'Acme')
    const bob = await join(ada.browser, organizationId, 'Bob')
    const { store } = await auth.$context
    const member = await store.findOne<{ id: string }>('member', eq('userId', bob.id))
    const update = (settings: Json) =>
      ada.browser.json<Code>('/organization/update', {
        body: { organizationId, data: { settings } },
      })
    await update({ maxSessionAge: 500_000 })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * 86_400_000 })

    // Act
    const answers = [
      await ada.browser.json<Code>('/organization/delete', { body: { organizationId } }),
      await ada.browser.json<Code>('/organization/update-member-role', {
        body: { organizationId, memberId: member?.id, role: 'owner' },
      }),
      await ada.browser.json<Code>('/organization/invite-member', {
        body: { organizationId, email: 'x@example.com', role: 'owner' },
      }),
      await update({ maxSessionAge: 600_000 }),
    ]
    const stricter = await update({ maxSessionAge: 400_000 })

    // Assert
    expect(answers.map((answer) => answer.data.code)).toEqual(Array(4).fill('SESSION_NOT_FRESH'))
    expect(stricter.status).toBe(200)
  })

  it('asks for a second factor instead when stepUpWithin is set', async () => {
    // Arrange
    const { person, createOrg } = orgAuth({ stepUpWithin: 300 })
    const ada = await person('Ada')
    const organizationId = await createOrg(ada.browser, 'Acme')

    // Act
    const refused = await ada.browser.json<Code>('/organization/delete', {
      body: { organizationId },
    })

    // Assert
    expect(refused.data.code).toBe('STEP_UP_REQUIRED')
  })
})
