import { afterEach, describe, expect, it } from 'vitest'
import { AuthUIProvider, ChangeEmail, ChangePassword, DeleteAccount, ProfileSettings } from '../src'
import { button, byLabel, click, fakeClient, flush, render, submit, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('account screens', () => {
  it('profile saves a trimmed name and refuses a javascript picture link', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <ProfileSettings user={{ name: 'Ada', image: null }} />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'Picture link'), ['javascript', 'alert(1)'].join(':'))
    await submit(container)
    const refused = container.textContent
    await type(byLabel(container, 'Picture link'), 'https://example.com/a.png')
    await type(byLabel(container, 'Name'), '  Ada L  ')
    await submit(container)
    // Assert
    expect(refused).toContain('Use an https link to a picture.')
    expect(client.requests.find((r) => r.path === '/update-user')?.body).toEqual({
      name: 'Ada L',
      image: 'https://example.com/a.png',
    })
    expect(container.textContent).toContain('Your profile is saved.')
  })

  it('change password sends revokeOtherSessions and clears every field', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <ChangePassword />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'Current password'), 'Old-Pass-Phrase-2025')
    await type(byLabel(container, 'New password'), 'Long-Pass-Phrase-2026')
    const meter = container.querySelector('[aria-live="polite"]')?.textContent
    await type(byLabel(container, 'Confirm password'), 'Long-Pass-Phrase-2026')
    await submit(container)
    // Assert
    expect(meter).toBe('Password strength: Strong')
    expect(client.requests.find((r) => r.path === '/change-password')?.body).toMatchObject({
      revokeOtherSessions: true,
    })
    expect(byLabel(container, 'Current password')?.value).toBe('')
    expect(container.textContent).toContain('Your password is changed.')
  })

  it('change email shows the same confirmation whatever the server knows', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <ChangeEmail requirePassword callbackURL="/settings" />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'New email'), 'new@example.com')
    await type(byLabel(container, 'Password'), 'Old-Pass-Phrase-2025')
    await submit(container)
    // Assert
    expect(client.requests.find((r) => r.path === '/change-email')?.body).toMatchObject({
      newEmail: 'new@example.com',
      callbackURL: '/settings',
    })
    expect(container.querySelector('h2')?.textContent).toBe('Check your email')
  })

  it('delete account needs the typed word before it sends anything', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      <AuthUIProvider client={client} links={{ signIn: '/sign-in' }}>
        <DeleteAccount />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'Confirmation'), 'delete')
    await submit(container)
    const early = client.requests.filter((r) => r.path === '/delete-user').length
    const refused = container.textContent
    await type(byLabel(container, 'Confirmation'), 'DELETE')
    await click(button(container, 'Delete my account'))
    await flush()
    // Assert
    expect(early).toBe(0)
    expect(refused).toContain('Type DELETE to confirm.')
    expect(container.querySelector('h2')?.textContent).toBe('Your account is deleted')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/sign-in')
  })

  it('delete account with email approval says to check email', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/delete-user', { data: { status: true, outcome: 'email-sent' }, error: null })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <DeleteAccount requirePassword confirmWord="ERASE" />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'Password'), 'Old-Pass-Phrase-2025')
    await type(byLabel(container, 'Confirmation'), 'ERASE')
    await submit(container)
    // Assert
    expect(container.textContent).toContain('Check your email to approve deleting your account.')
  })
})
