import { afterEach, describe, expect, it, vi } from 'vitest'
import { AuthUIProvider, EmailOtp, ForgotPassword, MagicLink, ResetPassword, SignUp } from '../src'
import { byLabel, fakeClient, render, submit, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('other screens', () => {
  it('sign-up shows the strength meter and goes to check-email', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-up/email', { data: { user: null, signedIn: false }, error: null })
    const { container } = await render(
      <AuthUIProvider client={client}>
        <SignUp />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'Name'), 'Ada')
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await type(byLabel(container, 'Password'), 'Long-Pass-Phrase-2026')
    const meter = container.querySelector('[aria-live="polite"]')?.textContent
    await type(byLabel(container, 'Confirm password'), 'Long-Pass-Phrase-2026')
    await submit(container)
    // Assert
    expect(meter).toBe('Password strength: Strong')
    expect(container.querySelector('h2')?.textContent).toBe('Check your email')
  })

  it('reset password with a bad token shows the invalid link screen', async () => {
    // Act
    const { container } = await render(
      <AuthUIProvider client={fakeClient()} links={{ forgotPassword: '/forgot' }}>
        <ResetPassword token="bad token" />
      </AuthUIProvider>,
    )
    // Assert
    expect(container.querySelector('h2')?.textContent).toBe('This link doesn’t work')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/forgot')
  })

  it('forgot password confirms without naming an account', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <ForgotPassword resetURL="/reset" />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await submit(container)
    // Assert
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'If an account uses this email, a reset link is on its way.',
    )
    expect(client.requests[0]?.body).toEqual({ email: 'ada@example.com', redirectTo: '/reset' })
  })

  it('email code sends, then verifies', async () => {
    // Arrange
    const client = fakeClient()
    const onSignedIn = vi.fn()
    const { container } = await render(
      <AuthUIProvider client={client}>
        <EmailOtp onSignedIn={onSignedIn} />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await submit(container)
    await type(byLabel(container, 'Code'), '123456')
    await submit(container)
    // Assert
    expect(onSignedIn).toHaveBeenCalledOnce()
    expect(client.requests.map((r) => r.path)).toEqual([
      '/email-otp/send-verification-otp',
      '/sign-in/email-otp',
    ])
  })

  it('magic link sends, then offers to send again', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      <AuthUIProvider client={client} callbackURL="/app">
        <MagicLink email="ada@example.com" />
      </AuthUIProvider>,
    )
    // Act
    await submit(container)
    // Assert
    expect(container.querySelector('h2')?.textContent).toBe('Check your email')
    expect(container.querySelector('button')?.textContent).toBe('Send again in 60s')
    expect(container.querySelector('button')?.disabled).toBe(true)
    expect(client.requests[0]?.body).toEqual({ email: 'ada@example.com', callbackURL: '/app' })
  })

  it('reset password sets the new password', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      <AuthUIProvider client={client} links={{ signIn: '/sign-in' }}>
        <ResetPassword token="tok123" />
      </AuthUIProvider>,
    )
    // Act
    await type(byLabel(container, 'New password'), 'brand new phrase')
    await type(byLabel(container, 'Confirm password'), 'brand new phrase')
    await submit(container)
    // Assert
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'Your password is changed. You can sign in now.',
    )
    expect(client.requests[0]?.body).toEqual({ token: 'tok123', newPassword: 'brand new phrase' })
  })
})
