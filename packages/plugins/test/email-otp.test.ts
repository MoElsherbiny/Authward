import { describe, expect, it, vi } from 'vitest'
import { emailOtp } from '../src/email-otp/plugin'
import type { EmailOtpData, EmailOtpOptions } from '../src/email-otp/types'
import { Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'

const EMAIL = 'ada@example.com'

function setup(options: Partial<EmailOtpOptions> = {}) {
  const sent: EmailOtpData[] = []
  const { auth, events } = pluginAuth([
    emailOtp({ sendVerificationOTP: (data) => void sent.push(data), ...options }),
  ])
  const lastCode = (): string => sent.at(-1)?.otp ?? ''
  return { auth, events, sent, lastCode }
}

const send = (browser: Browser, type: EmailOtpData['type'], email = EMAIL) =>
  browser.json('/email-otp/send-verification-otp', { body: { email, type } })

describe('email codes', () => {
  it('signs a new person up with a code and marks the email verified', async () => {
    // Arrange
    const { auth, lastCode } = setup()
    const browser = new Browser(auth)
    await send(browser, 'sign-in')

    // Act
    const signedIn = await browser.json<{ user: { emailVerified: boolean } }>(
      '/sign-in/email-otp',
      {
        body: { email: EMAIL, otp: lastCode(), name: 'Ada' },
      },
    )

    // Assert
    expect(lastCode()).toMatch(/^\d{6}$/)
    expect(signedIn.status).toBe(200)
    expect(signedIn.data.user.emailVerified).toBe(true)
  })

  it('works once only', async () => {
    // Arrange
    const { auth, lastCode } = setup()
    const browser = new Browser(auth)
    await send(browser, 'sign-in')
    const code = lastCode()
    await browser.json('/sign-in/email-otp', { body: { email: EMAIL, otp: code } })

    // Act
    const replay = await new Browser(auth).json<{ code: string }>('/sign-in/email-otp', {
      body: { email: EMAIL, otp: code },
    })

    // Assert
    expect(replay.data.code).toBe('INVALID_OTP')
  })

  it('locks the code after too many wrong tries, even if the right one comes next', async () => {
    // Arrange
    const { auth, lastCode } = setup({ allowedAttempts: 2 })
    const browser = new Browser(auth)
    await send(browser, 'sign-in')
    const right = lastCode()
    const wrong = right === '000000' ? '111111' : '000000'
    const tryCode = (otp: string) =>
      browser.json<{ code?: string }>('/sign-in/email-otp', { body: { email: EMAIL, otp } })

    // Act
    const first = await tryCode(wrong)
    const second = await tryCode(wrong)
    const third = await tryCode(right)

    // Assert
    expect(first.data.code).toBe('INVALID_OTP')
    expect(second.data.code).toBe('TOO_MANY_ATTEMPTS')
    expect(third.data.code).toBe('INVALID_OTP')
  })

  it('expires', async () => {
    // Arrange
    const { auth, lastCode } = setup({ expiresIn: 60 })
    const browser = new Browser(auth)
    await send(browser, 'sign-in')
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61_000 })

    // Act
    const late = await browser
      .json<{ code: string }>('/sign-in/email-otp', { body: { email: EMAIL, otp: lastCode() } })
      .finally(() => vi.useRealTimers())

    // Assert
    expect(late.data.code).toBe('INVALID_OTP')
  })

  it('verifies the email of a signed-in user', async () => {
    // Arrange
    const { auth, events, lastCode } = setup()
    const browser = await signedUp(auth)
    await send(browser, 'email-verification')

    // Act
    const verified = await browser.json('/email-otp/verify-email', {
      body: { email: EMAIL, otp: lastCode() },
    })
    const session = await browser.json<{ user: { emailVerified: boolean } }>('/get-session')

    // Assert
    expect(verified.data).toEqual({ status: true })
    expect(session.data.user.emailVerified).toBe(true)
    expect(events.map((event) => event.type)).toContain('email.verified')
  })

  it('resets the password with a code and keeps the old one from working', async () => {
    // Arrange
    const { auth, lastCode } = setup()
    await signedUp(auth)
    const browser = new Browser(auth)
    await send(browser, 'forget-password')

    // Act
    const reset = await browser.json('/email-otp/reset-password', {
      body: { email: EMAIL, otp: lastCode(), password: 'a brand new passphrase' },
    })
    const old = await signIn(new Browser(auth), PASSWORD)
    const fresh = await signIn(new Browser(auth), 'a brand new passphrase')

    // Assert
    expect(reset.data).toEqual({ status: true })
    expect(old.status).toBe(401)
    expect(fresh.status).toBe(200)
  })

  it('does not reset the password with a sign-in code', async () => {
    // Arrange
    const { auth, lastCode } = setup()
    await signedUp(auth)
    const browser = new Browser(auth)
    await send(browser, 'sign-in')

    // Act
    const reset = await browser.json<{ code: string }>('/email-otp/reset-password', {
      body: { email: EMAIL, otp: lastCode(), password: 'a brand new passphrase' },
    })

    // Assert
    expect(reset.data.code).toBe('INVALID_OTP')
  })

  it('answers the same for unknown emails and sends nothing they could use', async () => {
    // Arrange
    const { auth, sent } = setup({ disableSignUp: true })
    const browser = new Browser(auth)

    // Act
    const signInCode = await send(browser, 'sign-in', 'nobody@example.com')
    const resetCode = await send(browser, 'forget-password', 'nobody@example.com')
    const reset = await browser.json<{ code: string }>('/email-otp/reset-password', {
      body: { email: 'nobody@example.com', otp: '123456', password: 'a brand new passphrase' },
    })

    // Assert
    expect(signInCode.data).toEqual({ status: true })
    expect(resetCode.data).toEqual({ status: true })
    expect(sent).toHaveLength(0)
    expect(reset.data.code).toBe('INVALID_OTP')
  })

  it('refuses a code length outside 6 to 8', () => {
    // Act and Assert
    expect(() => emailOtp({ sendVerificationOTP: () => undefined, otpLength: 4 })).toThrowError(
      expect.objectContaining({ code: 'INVALID_OPTIONS' }),
    )
  })
})
