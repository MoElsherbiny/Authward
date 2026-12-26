import { afterEach, describe, expect, it, vi } from 'vitest'
import { EmailOtp, MagicLink, VerifyEmail } from '../src'
import { button, byLabel, fakeClient, flush, press, render, type } from './render'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('Email screens (React Native)', () => {
  it('magic link sends, then offers to send again', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(<MagicLink email="ada@example.com" />, {
      client,
      callbackURL: '/app',
    })
    // Act
    await press(button(container, 'Email me a link'))
    // Assert
    expect(container.querySelector('h2')?.textContent).toBe('Check your email')
    expect(container.textContent).toMatch(/Send again in \d+s/)
    expect(client.requests[0]?.body).toEqual({ email: 'ada@example.com', callbackURL: '/app' })
  })

  it('verify email checks the address before sending', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(<VerifyEmail />, { client })
    // Act
    await type(byLabel(container, 'Email'), 'not-an-email')
    await press(button(container, 'Email me a link'))
    // Assert
    expect(client.requests).toHaveLength(0)
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
  })

  it('email code sends, then verifies once', async () => {
    // Arrange
    const client = fakeClient()
    const onSignedIn = vi.fn()
    const { container } = await render(<EmailOtp onSignedIn={onSignedIn} />, { client })
    // Act
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await press(button(container, 'Send code'))
    await flush()
    const codeField = byLabel(container, 'Code')
    await type(codeField, '123456')
    await press(button(container, 'Verify'))
    await flush()
    // Assert
    expect(codeField?.getAttribute('autocomplete')).toBe('one-time-code')
    expect(onSignedIn).toHaveBeenCalledOnce()
    expect(client.requests.map((r) => r.path)).toEqual([
      '/email-otp/send-verification-otp',
      '/sign-in/email-otp',
    ])
  })

  it('changing the email keeps the send cooldown', async () => {
    // Arrange
    const client = fakeClient()
    const { container } = await render(<EmailOtp />, { client })
    await type(byLabel(container, 'Email'), 'ada@example.com')
    await press(button(container, 'Send code'))
    await flush()
    // Act
    await press(button(container, 'Use a different email'))
    await type(byLabel(container, 'Email'), 'other@example.com')
    await press(button(container, 'Send code'))
    await flush()
    // Assert
    expect(client.requests).toHaveLength(1)
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
  })
})
