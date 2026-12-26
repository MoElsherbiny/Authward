import { afterEach, describe, expect, it, vi } from 'vitest'
import { SignIn } from '../src'
import { button, byLabel, fakeClient, press, render, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

async function fill(container: HTMLElement): Promise<void> {
  await type(byLabel(container, 'Email'), 'ada@example.com')
  await type(byLabel(container, 'Password'), 'secret pass')
}

describe('SignIn (React Native)', () => {
  it('shows field errors and sends nothing when the form is empty', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(<SignIn />, { client })
    // Act
    await press(button(container, 'Sign in'))
    // Assert
    const alerts = [...container.querySelectorAll('[role="alert"]')].map((node) => node.textContent)
    expect(alerts).toContain('Fill in this field.')
    expect(alerts).toContain('Check the highlighted fields.')
    expect(client.requests).toHaveLength(0)
  })

  it('gives each input the keyboard and autofill hints a phone needs', async () => {
    // Act
    const { container } = await render(<SignIn />, { client: fakeClient() })
    // Assert
    expect(byLabel(container, 'Email')?.type).toBe('email')
    expect(byLabel(container, 'Email')?.getAttribute('autocomplete')).toBe('email')
    expect(byLabel(container, 'Password')?.type).toBe('password')
    expect(byLabel(container, 'Password')?.getAttribute('autocomplete')).toBe('current-password')
    expect(container.querySelector('h2')?.getAttribute('aria-level')).toBe('2')
  })

  it('signs in and calls onSignedIn', async () => {
    // Arrange
    const client = fakeClient()
    const onSignedIn = vi.fn()
    const { container } = await render(<SignIn onSignedIn={onSignedIn} />, {
      client,
      callbackURL: '/app',
    })
    await fill(container)
    // Act
    await press(button(container, 'Sign in'))
    // Assert
    expect(onSignedIn).toHaveBeenCalledOnce()
    expect(client.requests[0]?.body).toEqual({
      email: 'ada@example.com',
      password: 'secret pass',
      callbackURL: '/app',
    })
    expect(container.querySelector('h2')?.textContent).toBe('You’re signed in')
  })

  it('announces a server error as an alert', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/email', {
      data: null,
      error: { status: 401, code: 'INVALID_CREDENTIALS', message: 'nope' },
    })
    const { container } = await render(<SignIn />, { client })
    await fill(container)
    // Act
    await press(button(container, 'Sign in'))
    // Assert
    const alert = container.querySelector('[role="alert"]')
    expect(alert?.textContent).not.toBe('')
    expect(alert?.textContent).not.toContain('nope')
  })

  it('runs the two-factor step, switches methods and sends trust-device', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/email', {
      data: { challenge: 'totp', methods: ['totp', 'backup-code'] },
      error: null,
    })
    const { container } = await render(<SignIn />, { client })
    await fill(container)
    await press(button(container, 'Sign in'))
    // Act
    const heading = container.querySelector('h2')?.textContent
    const totp = byLabel(container, 'Authenticator app')
    const hints = [totp?.getAttribute('autocomplete'), totp?.getAttribute('inputmode')]
    await press(container.querySelector('[role="checkbox"]'))
    const checked = container.querySelector('[role="checkbox"]')?.getAttribute('aria-checked')
    await press(button(container, 'Backup code'))
    await type(byLabel(container, 'Backup code'), 'abcd-efgh')
    await press(button(container, 'Verify'))
    // Assert
    expect(heading).toBe('Two-step verification')
    expect(hints).toEqual(['one-time-code', 'numeric'])
    expect(checked).toBe('true')
    const body = JSON.stringify(client.requests.at(-1)?.body)
    expect(body).toContain('abcd-efgh')
    expect(body).toContain('true')
  })

  it('offers Send again for a mailed code and hides trust-device when asked', async () => {
    // Arrange
    const client = fakeClient()
    client.reply('/sign-in/email', { data: { challenge: 'email-otp' }, error: null })
    const { container } = await render(<SignIn offerTrustDevice={false} />, { client })
    await fill(container)
    await press(button(container, 'Sign in'))
    const before = client.requests.length
    // Act
    await press(button(container, 'Send again'))
    // Assert
    expect(client.requests.length).toBe(before + 1)
    expect(container.querySelector('[role="checkbox"]')).toBeNull()
  })

  it('shows and hides the password', async () => {
    // Arrange
    const { container } = await render(<SignIn />, { client: fakeClient() })
    // Act
    await press(button(container, 'Show password'))
    const shown = byLabel(container, 'Password')?.type
    await press(button(container, 'Hide password'))
    // Assert
    expect(shown).toBe('text')
    expect(byLabel(container, 'Password')?.type).toBe('password')
  })
})
