import { afterEach, describe, expect, it, vi } from 'vitest'
import { ui } from './lib'
import { button, byLabel, click, fakeClient, flush, render, submit, type } from './render'

const { ForgotPassword, ResetPassword, SignUp, UserButton } = ui

afterEach(() => {
  document.body.innerHTML = ''
})

describe('more screens (Angular)', () => {
  it('sign-up shows the strength meter and goes to check-email', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-up/email', { data: { user: null, signedIn: false }, error: null })
    const { container } = await render(SignUp, {}, { client })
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

  it('sign-up without the second password field signs in and links on', async () => {
    // Arrange
    const client = fakeClient()
    const signedIn = vi.fn()
    client.reply('/sign-up/email', { data: { user: { id: 'u1' }, signedIn: true }, error: null })
    const props = { confirmPassword: false, signedIn }
    const { container } = await render(SignUp, props, { client, links: { signIn: '/in' } })
    // Act
    await type(byLabel(container, 'Name'), 'Ada')
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await type(byLabel(container, 'Password'), 'Long-Pass-Phrase-2026')
    await submit(container)
    // Assert
    expect(byLabel(container, 'Confirm password')).toBeNull()
    expect(container.querySelector('[data-step]')?.getAttribute('data-step')).toMatch(
      /done|signed-up/,
    )
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/in')
  })

  it('forgot password confirms without naming an account', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(ForgotPassword, { resetURL: '/reset' }, { client })
    // Act
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await submit(container)
    // Assert
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'If an account uses this email, a reset link is on its way.',
    )
    expect(client.requests[0]?.body).toEqual({ email: 'ada@example.com', redirectTo: '/reset' })
  })

  it('reset password with a bad token shows the invalid link screen', async () => {
    // Act
    const { container } = await render(
      ResetPassword,
      { token: 'bad token' },
      { client: fakeClient(), links: { forgotPassword: '/forgot' } },
    )
    // Assert
    expect(container.querySelector('h2')?.textContent).toBe('This link doesn’t work')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/forgot')
  })

  it('reset password sets the new password', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(
      ResetPassword,
      { token: 'tok123' },
      { client, links: { signIn: '/sign-in' } },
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

describe('UserButton (Angular)', () => {
  it('opens a menu with a safe settings link and signs out', async () => {
    // Arrange
    const client = fakeClient()
    const signedOut = vi.fn()
    const user = { name: 'Ada Lovelace', email: 'ada@a.test', image: 'http://insecure.test/a.png' }
    const props = { user, settingsURL: '/account', signedOut }
    const { container } = await render(UserButton, props, { client })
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
    expect(signedOut).toHaveBeenCalled()
  })

  it('shows a safe https picture with no referrer', async () => {
    // Act
    const user = { email: 'ada@a.test', image: 'https://cdn.test/a.png' }
    const { container } = await render(UserButton, { user }, { client: fakeClient() })
    // Assert
    const img = container.querySelector('img')
    expect(img?.getAttribute('src')).toBe('https://cdn.test/a.png')
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer')
  })

  it('closes on Escape and returns focus, and drops an unsafe settings link', async () => {
    // Arrange
    const props = { user: { email: 'zoe@a.test' }, settingsURL: ['javascript', 'x'].join(':') }
    const { container, dispose } = await render(UserButton, props, { client: fakeClient() })
    const trigger = container.querySelector('button')
    await click(trigger)
    const link = container.querySelector('a')
    // Act
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    await flush()
    const stillOpen = trigger?.getAttribute('aria-expanded')
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flush()
    const expanded = trigger?.getAttribute('aria-expanded')
    const focused = document.activeElement
    dispose()
    // Assert
    expect(link).toBeNull()
    expect(stillOpen).toBe('true')
    expect(expanded).toBe('false')
    expect(focused).toBe(trigger)
  })
})
