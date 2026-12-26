import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  AcceptInvitation,
  AuthUIProvider,
  CreateOrganization,
  OrganizationSwitcher,
  UserButton,
} from '../src'
import { button, byLabel, click, fakeClient, flush, render, submit, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

const orgs = [
  { id: 'o1', name: 'Acme', slug: 'acme', logo: ['javascript', 'x'].join(':') },
  { id: 'o2', name: 'Beta', slug: 'beta', logo: 'https://cdn.test/b.png' },
]

describe('organization screens', () => {
  it('switcher marks the open organization and opens another', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/list', { data: orgs, error: null })
    client.reply('/organization/list', { data: orgs, error: null })
    const onSwitch = vi.fn()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <OrganizationSwitcher activeOrganizationId="o1" onSwitch={onSwitch} />
      </AuthUIProvider>,
    )
    await flush()
    // Act
    const rows = [...container.querySelectorAll('li')].map((li) => li.textContent)
    const openButtons = [...container.querySelectorAll('button')].filter(
      (item) => item.textContent === 'Open',
    )
    const acmeLocked = openButtons[1]?.disabled
    await click(openButtons[2])
    await flush()
    // Assert
    expect(rows).toHaveLength(3)
    expect(rows[1]).toContain('Open now')
    expect(container.querySelectorAll('li')[2]?.textContent).toContain('Open now')
    expect(acmeLocked).toBe(true)
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://cdn.test/b.png')
    expect(container.innerHTML).not.toContain('javascript:')
    expect(client.requests.find((r) => r.path === '/organization/set-active')?.body).toEqual({
      organizationId: 'o2',
    })
    expect(onSwitch).toHaveBeenCalledWith('o2')
  })

  it('create fills the address from the name and reports the new organization', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/create', { data: { id: 'o9', slug: 'acme-labs' }, error: null })
    const onCreated = vi.fn()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <CreateOrganization onCreated={onCreated} />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'Organization name'), 'Acme Labs')
    const slug = byLabel(container, 'Address')?.value
    await submit(container)
    await flush()
    // Assert
    expect(slug).toBe('acme-labs')
    expect(onCreated).toHaveBeenCalledWith({ id: 'o9', slug: 'acme-labs' })
    expect(container.textContent).toContain('Your organization is created.')
    await click(button(container, 'Create organization'))
    expect(byLabel(container, 'Organization name')?.value).toBe('')
  })

  it('accept invitation shows who invited and joins', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/get-invitation', {
      data: {
        organizationName: 'Acme',
        role: 'admin',
        status: 'pending',
        inviterEmail: 'a@b.test',
      },
      error: null,
    })
    const onAccepted = vi.fn()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <AcceptInvitation invitationId="inv_1" continueURL="/app" onAccepted={onAccepted} />
      </AuthUIProvider>,
    )
    await flush()
    // Act
    const invite = container.textContent
    await click(button(container, 'Accept'))
    await flush()
    // Assert
    expect(invite).toContain('a@b.test invited you to join Acme as Admin.')
    expect(onAccepted).toHaveBeenCalled()
    expect(container.textContent).toContain('You joined Acme')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/app')
  })

  it('accept invitation declines, and a bad link makes no request', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/get-invitation', {
      data: { organizationName: 'Acme', role: 'custom-role', status: 'pending' },
      error: null,
    })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <AcceptInvitation invitationId="inv_1" />
        <AcceptInvitation invitationId="../evil" />
      </AuthUIProvider>,
    )
    await flush()
    // Act
    const invite = container.textContent
    await click(button(container, 'Decline'))
    await flush()
    // Assert
    expect(invite).toContain('join Acme as custom-role')
    expect(invite).toContain('This invitation doesn’t work')
    expect(container.textContent).toContain('Invitation declined')
    expect(client.requests.filter((r) => r.path === '/organization/get-invitation')).toHaveLength(1)
  })
})

describe('UserButton', () => {
  it('opens a menu with a safe settings link and signs out', async () => {
    // Arrange
    const client = fakeClient()
    const onSignOut = vi.fn()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <UserButton
          user={{ name: 'Ada Lovelace', email: 'ada@a.test', image: 'http://insecure.test/a.png' }}
          settingsURL="/account"
          onSignOut={onSignOut}
        />
      </AuthUIProvider>,
    )
    const trigger = container.querySelector('button')
    // Act
    await click(trigger)
    const menu = container.textContent
    await click(button(container, 'Sign out'))
    await flush()
    // Assert
    expect(trigger?.getAttribute('aria-label')).toBe('Account menu for Ada Lovelace')
    expect(trigger?.textContent).toBe('AL')
    expect(menu).toContain('Signed in as ada@a.test')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/account')
    expect(client.requests[0]?.path).toBe('/sign-out')
    expect(onSignOut).toHaveBeenCalled()
  })

  it('closes on Escape and returns focus, and drops an unsafe settings link', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <UserButton user={{ email: 'zoe@a.test' }} settingsURL={['javascript', 'x'].join(':')} />
      </AuthUIProvider>,
    )
    const trigger = container.querySelector('button')
    await click(trigger)
    const link = container.querySelector('a')
    // Act
    await click(container.querySelector('.ag-hint'))
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    const stillOpen = trigger?.getAttribute('aria-expanded')
    await flush()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flush()
    // Assert
    expect(link).toBeNull()
    expect(stillOpen).toBe('true')
    expect(trigger?.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })
})
