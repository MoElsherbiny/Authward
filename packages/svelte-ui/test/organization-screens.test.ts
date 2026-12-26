import { afterEach, describe, expect, it, vi } from 'vitest'
import { fail, ok } from '../../../tooling/ui-tests/kit'
import {
  AcceptInvitation,
  CreateOrganization,
  OrganizationMembers,
  OrganizationSwitcher,
} from '../src'
import { button, byLabel, choose, click, fakeClient, flush, render, submit, type } from './render'

afterEach(() => {
  document.body.replaceChildren()
})

const heading = (root: HTMLElement): string | undefined =>
  root.querySelector('h2')?.textContent?.trim()

describe('OrganizationSwitcher (Svelte)', () => {
  const ACME = { id: 'o1', name: 'Acme', slug: 'acme', logo: 'https://cdn.test/acme.png' }
  const BETA = { id: 'o2', name: 'Beta', slug: 'beta', logo: null }

  it('marks the open organization, then opens another and the personal account', async () => {
    // Arrange
    const client = fakeClient()
    for (let i = 0; i < 3; i += 1) client.reply('/organization/list', ok([ACME, BETA]))
    const onswitch = vi.fn()
    const props = { activeOrganizationId: 'o1', onswitch }
    const { container } = await render(OrganizationSwitcher, props, { client })
    const rows = () => [...container.querySelectorAll('li')]
    const openNow = () => rows().findIndex((row) => row.textContent?.includes('Open now'))
    const before = openNow()
    const disabled = rows().map((row) => row.querySelector('button')?.disabled)
    // Act
    await click(rows()[2]?.querySelector('button'))
    await flush()
    const after = openNow()
    await click(rows()[0]?.querySelector('button'))
    await flush()
    // Assert
    expect([before, after, openNow()]).toEqual([1, 2, 0])
    expect(disabled).toEqual([false, true, false])
    expect(onswitch.mock.calls).toEqual([['o2'], [null]])
  })

  it('leaves out the personal account when asked, and reports no switch that failed', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/list', ok([BETA]))
    client.reply('/organization/set-active', fail('PERMISSION_DENIED', 403))
    const onswitch = vi.fn()
    const props = { allowPersonal: false, onswitch }
    const { container } = await render(OrganizationSwitcher, props, { client })
    // Act
    await click(button(container, 'Open'))
    await flush()
    // Assert
    expect(container.querySelectorAll('li')).toHaveLength(1)
    expect(onswitch).not.toHaveBeenCalled()
    expect(container.querySelector('[role="alert"]')?.textContent?.trim()).not.toBe('')
  })
})

describe('CreateOrganization (Svelte)', () => {
  it('fills the address from the name, creates it and can start again', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/create', ok({ id: 'o1', slug: 'acme-inc' }))
    const oncreated = vi.fn()
    const props = { keepCurrentActive: true, oncreated }
    const { container } = await render(CreateOrganization, props, { client })
    // Act
    await type(byLabel(container, 'Organization name'), 'Acme Inc')
    const slug = byLabel(container, 'Address')?.value
    await submit(container)
    await flush()
    const step = container.querySelector('[data-step]')?.getAttribute('data-step')
    await click(button(container, 'Create organization'))
    // Assert
    expect(slug).toBe('acme-inc')
    expect(client.requests[0]?.body).toEqual({
      name: 'Acme Inc',
      slug: 'acme-inc',
      keepCurrentActive: true,
    })
    expect(oncreated).toHaveBeenCalledWith({ id: 'o1', slug: 'acme-inc' })
    expect(step).toBe('done')
    expect(byLabel(container, 'Organization name')?.value).toBe('')
  })

  it('keeps an address someone typed and explains when it is taken', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/create', fail('SLUG_TAKEN', 409))
    const oncreated = vi.fn()
    const { container } = await render(CreateOrganization, { oncreated }, { client })
    // Act
    await type(byLabel(container, 'Address'), 'mine')
    await type(byLabel(container, 'Organization name'), 'Acme')
    await submit(container)
    // Assert
    expect(byLabel(container, 'Address')?.value).toBe('mine')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      'That address is taken',
    )
    expect(oncreated).not.toHaveBeenCalled()
  })
})

describe('invitations (Svelte)', () => {
  it('invites someone, lists the invitation and cancels it on the second press', async () => {
    // Arrange
    const client = fakeClient()
    const row = { id: 'i1', email: 'sam@a.test', role: 'admin', status: 'pending' }
    client.reply('/organization/list-invitations', ok([]))
    client.reply('/organization/list-invitations', ok([{ ...row, expiresAt: '2027-01-31' }]))
    client.reply('/organization/list-invitations', ok([]))
    const props = { organizationId: 'o1' }
    const { container } = await render(OrganizationMembers, props, { client })
    const empty = container.textContent
    // Act
    await type(byLabel(container, 'Email'), 'sam@a.test')
    await choose(byLabel(container, 'Role'), 'admin')
    await submit(container)
    await flush()
    const listed = container.querySelector('li')?.textContent
    await click(button(container, 'Cancel'))
    await click(button(container, 'Press again to confirm'))
    await flush()
    // Assert
    const body = (path: string) => client.requests.find((r) => r.path === path)?.body
    expect(empty).toContain('No invitations waiting.')
    expect(body('/organization/invite-member')).toEqual({
      organizationId: 'o1',
      email: 'sam@a.test',
      role: 'admin',
    })
    expect(listed).toMatch(/sam@a\.test.*Admin · Expires/)
    expect(body('/organization/cancel-invitation')).toEqual({ invitationId: 'i1' })
    expect(container.querySelector('li')).toBeNull()
  })

  it('hides the invite form from people who cannot invite', async () => {
    // Act
    const props = { canInvite: false }
    const { container } = await render(OrganizationMembers, props, { client: fakeClient() })
    // Assert
    expect(container.querySelector('form')).toBeNull()
  })

  const INVITED = { organizationName: 'Acme', role: 'admin', status: 'pending' }
  const PATH = '/organization/get-invitation'

  it('tries again after a failure, then joins', async () => {
    // Arrange
    const client = fakeClient()
    client.reply(PATH, fail('NETWORK_ERROR', 0))
    client.reply(PATH, ok({ ...INVITED, inviterEmail: 'bo@a.test' }))
    const onaccepted = vi.fn()
    const props = { invitationId: 'inv_1', continueURL: '/app', onaccepted }
    const { container } = await render(AcceptInvitation, props, { client })
    // Act
    await click(button(container, 'Try again'))
    await flush()
    const text = container.textContent
    await click(button(container, 'Accept'))
    await flush()
    // Assert
    expect(text).toContain('bo@a.test invited you to join Acme as Admin.')
    expect(heading(container)).toBe('You joined Acme')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/app')
    expect(onaccepted).toHaveBeenCalledOnce()
  })

  it('asks for a verified email before joining, and lets people decline', async () => {
    // Arrange
    const client = fakeClient()
    client.reply(PATH, ok(INVITED))
    client.reply('/organization/accept-invitation', fail('EMAIL_NOT_VERIFIED', 403))
    const onaccepted = vi.fn()
    const props = { invitationId: 'inv_1', onaccepted }
    const provider = { client, links: { verifyEmail: '/verify' } }
    const { container } = await render(AcceptInvitation, props, provider)
    const text = container.textContent
    // Act
    await click(button(container, 'Accept'))
    await flush()
    const link = container.querySelector('a')?.getAttribute('href')
    await click(button(container, 'Decline'))
    await flush()
    // Assert
    expect(text).toContain('You’re invited to join Acme as Admin.')
    expect(link).toBe('/verify')
    expect(onaccepted).not.toHaveBeenCalled()
    expect(heading(container)).toBe('Invitation declined')
  })
})
