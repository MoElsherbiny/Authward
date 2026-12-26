import { afterEach, describe, expect, it, vi } from 'vitest'
import { ForgotPassword, ResetPassword, SignUp } from '../src'
import { button, byLabel, fakeClient, press, render, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

function step(container: HTMLElement): string | null | undefined {
  return container.querySelector('[data-testid^="ag-step-"]')?.getAttribute('data-testid')
}

describe('Sign-up and password screens (React Native)', () => {
  it('sign-up shows the strength in words and goes to check-email', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-up/email', { data: { user: null, signedIn: false }, error: null })
    const { container } = await render(<SignUp />, { client })
    // Act
    await type(byLabel(container, 'Name'), 'Ada')
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await type(byLabel(container, 'Password'), 'Long-Pass-Phrase-2026')
    const meter = container.querySelector('[aria-live="polite"]')?.textContent
    await type(byLabel(container, 'Confirm password'), 'Long-Pass-Phrase-2026')
    await press(button(container, 'Create account'))
    // Assert
    expect(meter).toBe('Password strength: Strong')
    expect(byLabel(container, 'Password')?.getAttribute('autocomplete')).toBeUndefined()
    expect(container.querySelector('h2')?.textContent).toBe('Check your email')
  })

  it('sign-up without the second field signs in and links back through onNavigate', async () => {
    // Arrange
    const client = fakeClient()
    const onSignedIn = vi.fn()
    const onNavigate = vi.fn()
    client.reply('/sign-up/email', { data: { user: { id: 'u1' }, signedIn: true }, error: null })
    const { container } = await render(<SignUp confirmPassword={false} onSignedIn={onSignedIn} />, {
      client,
      links: { signIn: '/in' },
      onNavigate,
    })
    // Act
    await type(byLabel(container, 'Name'), 'Ada')
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await type(byLabel(container, 'Password'), 'Long-Pass-Phrase-2026')
    await press(button(container, 'Create account'))
    await press(container.querySelector('[role="link"]'))
    // Assert
    expect(byLabel(container, 'Confirm password')).toBeNull()
    expect(step(container)).toMatch(/done|signed-up/)
    expect(onNavigate).toHaveBeenCalledWith('/in')
  })

  it('forgot password confirms without naming an account', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(<ForgotPassword resetURL="/reset" />, { client })
    // Act
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await press(button(container, 'Reset password'))
    // Assert
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'If an account uses this email, a reset link is on its way.',
    )
    expect(client.requests[0]?.body).toEqual({ email: 'ada@example.com', redirectTo: '/reset' })
  })

  it('reset password with a bad token shows the invalid link screen', async () => {
    // Arrange
    const onNavigate = vi.fn()
    const { container } = await render(<ResetPassword token="bad token" />, {
      client: fakeClient(),
      links: { forgotPassword: '/forgot' },
      onNavigate,
    })
    // Act
    await press(container.querySelector('[role="link"]'))
    // Assert
    expect(container.querySelector('h2')?.textContent).toBe('This link doesn’t work')
    expect(onNavigate).toHaveBeenCalledWith('/forgot')
  })

  it('reset password sets the new password', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(<ResetPassword token="tok123" />, { client })
    // Act
    await type(byLabel(container, 'New password'), 'brand new phrase')
    await type(byLabel(container, 'Confirm password'), 'brand new phrase')
    await press(button(container, 'Set new password'))
    // Assert
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'Your password is changed. You can sign in now.',
    )
    expect(client.requests[0]?.body).toEqual({ token: 'tok123', newPassword: 'brand new phrase' })
  })
})
