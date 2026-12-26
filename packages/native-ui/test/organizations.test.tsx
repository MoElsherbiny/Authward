import { Text } from 'react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AcceptInvitation, CreateOrganization, OrganizationSwitcher, TwoFactorSetup } from '../src'
import { button, byLabel, fakeClient, flush, press, render, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

const orgs = [
  { id: 'o1', name: 'Acme', slug: 'acme', logo: ['javascript', 'x'].join(':') },
  { id: 'o2', name: 'Beta', slug: 'beta', logo: 'https://cdn.test/b.png' },
]
const uri = 'otpauth://totp/App:ada?secret=JBSWY3DPEHPK3PXPJBSWY3DP&issuer=App'
const opens = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLElement>('[role="button"]')].filter(
    (item) => item.textContent === 'Open',
  )

describe('Organization screens (React Native)', () => {
  it('switcher marks the open organization and opens another', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/list', { data: orgs, error: null })
    client.reply('/organization/list', { data: orgs, error: null })
    const onSwitch = vi.fn()
    const { container } = await render(
      <OrganizationSwitcher activeOrganizationId="o1" onSwitch={onSwitch} />,
      { client },
    )
    await flush()
    // Act
    const rows = [...container.querySelectorAll('[role="listitem"]')].map((li) => li.textContent)
    const acmeLocked = opens(container)[1]?.getAttribute('aria-disabled')
    await press(opens(container)[2])
    // Assert
    expect(rows).toHaveLength(3)
    expect(rows[1]).toContain('Open now')
    expect(acmeLocked).toBe('true')
    expect(container.innerHTML).not.toContain('javascript:')
    expect(client.requests.find((r) => r.path === '/organization/set-active')?.body).toEqual({
      organizationId: 'o2',
    })
    expect(onSwitch).toHaveBeenCalledWith('o2')
  })

  it('lets someone back to their personal account when the list fails to load', async () => {
    // Arrange
    const client = fakeClient()
    const error = { code: 'NETWORK_ERROR', status: 503, message: 'raw server text' }
    client.reply('/organization/list', { data: null, error })
    const { container } = await render(<OrganizationSwitcher activeOrganizationId="o1" />, {
      client,
    })
    await flush()
    // Act
    await press(opens(container)[0])
    // Assert
    const sent = client.requests.find((r) => r.path === '/organization/set-active')
    expect(sent?.body).toEqual({ organizationId: null })
  })

  it('create fills the address from the name and reports the new organization', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/organization/create', { data: { id: 'o9', slug: 'acme-labs' }, error: null })
    const onCreated = vi.fn()
    const { container } = await render(<CreateOrganization onCreated={onCreated} />, { client })
    // Act
    await type(byLabel(container, 'Organization name'), 'Acme Labs')
    const slug = byLabel(container, 'Address')?.value
    await press(button(container, 'Create organization'))
    // Assert
    expect(slug).toBe('acme-labs')
    expect(onCreated).toHaveBeenCalledWith({ id: 'o9', slug: 'acme-labs' })
    expect(container.textContent).toContain('Your organization is created.')
  })

  it('accept invitation shows who invited and joins; a bad link makes no request', async () => {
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
      <>
        <AcceptInvitation invitationId="inv_1" onAccepted={onAccepted} />
        <AcceptInvitation invitationId="../evil" />
      </>,
      { client },
    )
    await flush()
    // Act
    const invite = container.textContent
    await press(button(container, 'Accept'))
    // Assert
    expect(invite).toContain('a@b.test invited you to join Acme as Admin.')
    expect(invite).toContain('This invitation doesn’t work')
    expect(onAccepted).toHaveBeenCalled()
    expect(container.textContent).toContain('You joined Acme')
    expect(client.requests.filter((r) => r.path === '/organization/get-invitation')).toHaveLength(1)
  })

  it('two-factor setup turns on with password, scan, code and backup codes, then forgets them', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/two-factor/enable', {
      data: { totpURI: uri, backupCodes: ['aaaa-1111', 'bbbb-2222'] },
      error: null,
    })
    const copyText = vi.fn()
    const { container } = await render(
      <TwoFactorSetup enabled={false} renderQr={(value) => <Text>QR {value.length}</Text>} />,
      { client, copyText },
    )
    // Act
    await press(button(container, 'Turn on'))
    await type(byLabel(container, 'Password'), 'Old-Pass-Phrase-2025')
    await press(button(container, 'Continue'))
    const scan = container.textContent
    await type(byLabel(container, 'Code'), '123 456')
    await press(button(container, 'Verify'))
    const codes = [...container.querySelectorAll('[role="listitem"]')].map((li) => li.textContent)
    await press(button(container, 'Copy'))
    await press(button(container, 'I saved my codes'))
    // Assert
    expect(scan).toContain('JBSWY3DPEHPK3PXPJBSWY3DP')
    expect(scan).toContain(`QR ${uri.length}`)
    expect(client.requests.find((r) => r.path === '/two-factor/confirm')?.body).toEqual({
      code: '123456',
    })
    expect(codes).toEqual(['aaaa-1111', 'bbbb-2222'])
    expect(copyText).toHaveBeenCalledWith('aaaa-1111\nbbbb-2222')
    expect(container.textContent).not.toContain('aaaa-1111')
    expect(container.textContent).toContain('On')
  })
})
