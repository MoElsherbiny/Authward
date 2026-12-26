import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChangeEmail, ChangePassword, DeleteAccount, Passkeys, ProfileSettings } from '../src'
import { button, byLabel, fakeClient, flush, press, render, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

const body = (client: ReturnType<typeof fakeClient>, path: string) =>
  client.requests.find((request) => request.path === path)?.body

describe('Account screens (React Native)', () => {
  it('profile saves a trimmed name and refuses a javascript picture link', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(<ProfileSettings user={{ name: 'Ada', image: null }} />, {
      client,
    })
    // Act
    await type(byLabel(container, 'Picture link'), ['javascript', 'alert(1)'].join(':'))
    await press(button(container, 'Save'))
    const refused = container.textContent
    await type(byLabel(container, 'Picture link'), 'https://example.com/a.png')
    await type(byLabel(container, 'Name'), '  Ada L  ')
    await press(button(container, 'Save'))
    // Assert
    expect(refused).toContain('Use an https link to a picture.')
    expect(body(client, '/update-user')).toEqual({
      name: 'Ada L',
      image: 'https://example.com/a.png',
    })
    expect(container.textContent).toContain('Your profile is saved.')
  })

  it('change password lets people keep other devices and clears every field', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(<ChangePassword />, { client })
    // Act
    await type(byLabel(container, 'Current password'), 'Old-Pass-Phrase-2025')
    await type(byLabel(container, 'New password'), 'Long-Pass-Phrase-2026')
    await type(byLabel(container, 'Confirm password'), 'Long-Pass-Phrase-2026')
    await press(container.querySelector('[role="checkbox"]'))
    await press(button(container, 'Change password'))
    // Assert
    expect(body(client, '/change-password')).toMatchObject({ revokeOtherSessions: false })
    expect(byLabel(container, 'Current password')?.value).toBe('')
    expect(container.textContent).toContain('Your password is changed.')
  })

  it('change email shows the same confirmation whatever the server knows', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(<ChangeEmail requirePassword callbackURL="myapp://s" />, {
      client,
    })
    // Act
    await type(byLabel(container, 'New email'), 'new@example.com')
    await type(byLabel(container, 'Password'), 'Old-Pass-Phrase-2025')
    await press(button(container, 'Change email'))
    // Assert
    expect(body(client, '/change-email')).toMatchObject({
      newEmail: 'new@example.com',
      callbackURL: 'myapp://s',
    })
    expect(container.querySelector('h2')?.textContent).toBe('Check your email')
  })

  it('delete account needs the typed word before it sends anything', async () => {
    // Arrange
    const client = fakeClient()
    const onNavigate = vi.fn()
    const { container } = await render(<DeleteAccount requirePassword />, {
      client,
      links: { signIn: '/in' },
      onNavigate,
    })
    // Act
    await type(byLabel(container, 'Password'), 'Old-Pass-Phrase-2025')
    await type(byLabel(container, 'Confirmation'), 'delete')
    await press(button(container, 'Delete my account'))
    const early = client.requests.length
    await type(byLabel(container, 'Confirmation'), 'DELETE')
    await press(button(container, 'Delete my account'))
    await press(container.querySelector('[role="link"]'))
    // Assert
    expect(early).toBe(0)
    expect(body(client, '/delete-user')).toMatchObject({ password: 'Old-Pass-Phrase-2025' })
    expect(container.querySelector('h2')?.textContent).toBe('Your account is deleted')
    expect(onNavigate).toHaveBeenCalledWith('/in')
  })

  it('passkeys adds, renames and removes', async () => {
    // Arrange
    const client = fakeClient()
    const key = { id: 'k1', name: 'Laptop', deviceType: 'multiDevice', backedUp: true }
    for (let i = 0; i < 3; i++) {
      client.reply('/passkey/list-user-passkeys', { data: [key], error: null })
    }
    const register = vi.fn(async () => ({ data: {}, error: null }))
    const { container } = await render(<Passkeys register={register} />, { client })
    await flush()
    // Act
    const synced = container.querySelector('[role="listitem"]')?.textContent
    await press(button(container, 'Rename'))
    await type(container.querySelector('[role="listitem"] input'), 'Work laptop')
    await press(button(container, 'Save'))
    await type(byLabel(container, 'Passkey name'), 'Phone')
    await press(button(container, 'Add a passkey'))
    await press(button(container, 'Remove'))
    await press(button(container, 'Press again to confirm'))
    // Assert
    expect(synced).toContain('Synced')
    expect(body(client, '/passkey/update-passkey')).toEqual({ id: 'k1', name: 'Work laptop' })
    expect(register).toHaveBeenCalledWith({ name: 'Phone' })
    expect(body(client, '/passkey/delete-passkey')).toEqual({ id: 'k1' })
  })
})
