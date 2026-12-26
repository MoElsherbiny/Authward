import { describe, expect, it } from 'vitest'
import { phoneNumber } from '../src/phone-number/plugin'
import type { PhoneNumberOptions, PhoneOtpData } from '../src/phone-number/types'
import { Browser, PASSWORD, pluginAuth, signedUp } from './fixtures/harness'

const NUMBER = '+14155550123'
type PhoneSession = { user: { id: string; phoneNumber: string; phoneNumberVerified: boolean } }

function setup(options: Partial<PhoneNumberOptions> = {}) {
  const sent: PhoneOtpData[] = []
  const { auth, events } = pluginAuth([
    phoneNumber({
      sendOTP: (data) => void sent.push(data),
      signUpOnVerification: { getTempEmail: (number) => `${number.slice(1)}@phone.test` },
      ...options,
    }),
  ])
  return { auth, events, sent, lastCode: (): string => sent.at(-1)?.code ?? '' }
}

/** Signs a new phone user up with a code, in a fresh browser. */
async function phoneUser(ctx: ReturnType<typeof setup>) {
  const browser = new Browser(ctx.auth)
  await browser.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
  const signedIn = await browser.json<PhoneSession>('/phone-number/verify', {
    body: { phoneNumber: NUMBER, code: ctx.lastCode() },
  })
  return { browser, signedIn }
}

describe('phone number', () => {
  it('signs a new number up with a code and marks it verified', async () => {
    // Arrange
    const ctx = setup()

    // Act
    const { signedIn } = await phoneUser(ctx)

    // Assert
    expect(ctx.sent[0]).toMatchObject({ phoneNumber: NUMBER, purpose: 'sign-in' })
    expect(signedIn.status).toBe(200)
    expect(signedIn.data.user).toMatchObject({ phoneNumber: NUMBER, phoneNumberVerified: true })
  })

  it('reads numbers with spaces and brackets, and refuses numbers that are not international', async () => {
    // Arrange
    const ctx = setup()
    const browser = new Browser(ctx.auth)

    // Act
    const spaced = await browser.json('/phone-number/send-otp', {
      body: { phoneNumber: '+1 (415) 555-0123' },
    })
    const local = await browser.json<{ code: string }>('/phone-number/send-otp', {
      body: { phoneNumber: '0415 555 0123' },
    })

    // Assert
    expect(spaced.data).toEqual({ status: true })
    expect(ctx.sent[0]?.phoneNumber).toBe(NUMBER)
    expect(local.status).toBe(400)
  })

  it('sends nothing to countries outside the allow-list', async () => {
    // Arrange
    const ctx = setup({ allowedCountries: ['+44'] })

    // Act
    const answer = await new Browser(ctx.auth).json<{ code: string }>('/phone-number/send-otp', {
      body: { phoneNumber: NUMBER },
    })

    // Assert
    expect(answer.data.code).toBe('PHONE_NUMBER_NOT_ALLOWED')
    expect(ctx.sent).toHaveLength(0)
  })

  it('caps the codes one number gets in an hour', async () => {
    // Arrange
    const ctx = setup({ maxCodesPerHour: 2 })
    const send = () =>
      new Browser(ctx.auth).json<{ code?: string }>('/phone-number/send-otp', {
        body: { phoneNumber: NUMBER },
      })

    // Act
    await send()
    await send()
    const third = await send()

    // Assert
    expect(third.data.code).toBe('TOO_MANY_CODES')
    expect(ctx.sent).toHaveLength(2)
  })

  it('locks a code after too many wrong tries and refuses a replay', async () => {
    // Arrange
    const ctx = setup({ allowedAttempts: 2 })
    const { signedIn } = await phoneUser(ctx)
    const used = ctx.lastCode()
    const browser = new Browser(ctx.auth)
    await browser.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    const verify = (code: string) =>
      browser.json<{ code?: string }>('/phone-number/verify', {
        body: { phoneNumber: NUMBER, code },
      })

    // Act
    const replay = await verify(used === ctx.lastCode() ? '999999' : used)
    const locked = await verify('000000')
    const after = await verify(ctx.lastCode())

    // Assert
    expect(signedIn.status).toBe(200)
    expect(replay.data.code).toBe('INVALID_OTP')
    expect(locked.data.code).toBe('TOO_MANY_ATTEMPTS')
    expect(after.data.code).toBe('INVALID_OTP')
  })

  it('does not sign up unknown numbers without signUpOnVerification', async () => {
    // Arrange
    const sent: PhoneOtpData[] = []
    const { auth } = pluginAuth([phoneNumber({ sendOTP: (data) => void sent.push(data) })])

    // Act
    const answer = await new Browser(auth).json('/phone-number/send-otp', {
      body: { phoneNumber: NUMBER },
    })

    // Assert
    expect(answer.data).toEqual({ status: true })
    expect(sent).toHaveLength(0)
  })

  it('adds a verified number to the signed-in user, once', async () => {
    // Arrange
    const ctx = setup()
    const browser = await signedUp(ctx.auth)
    await browser.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })

    // Act
    const added = await browser.json('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: ctx.lastCode() },
    })
    const session = await browser.json<PhoneSession>('/get-session')

    // Assert
    expect(ctx.sent[0]?.purpose).toBe('verify')
    expect(added.data).toEqual({ status: true })
    expect(session.data.user).toMatchObject({ phoneNumber: NUMBER, phoneNumberVerified: true })
    expect(ctx.events.map((event) => event.type)).toContain('phone-number.verified')
  })

  it('refuses a number that belongs to someone else', async () => {
    // Arrange
    const ctx = setup()
    await phoneUser(ctx)
    const browser = await signedUp(ctx.auth)
    await browser.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })

    // Act
    const taken = await browser.json<{ code: string }>('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: ctx.lastCode() },
    })

    // Assert
    expect(taken.data.code).toBe('PHONE_NUMBER_IN_USE')
  })

  it('signs in with the number and password, and resets the password by code', async () => {
    // Arrange
    const ctx = setup()
    const browser = await signedUp(ctx.auth)
    await browser.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    await browser.call('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: ctx.lastCode() },
    })
    const signIn = (password: string) =>
      new Browser(ctx.auth).json<{ code?: string }>('/sign-in/phone-number', {
        body: { phoneNumber: NUMBER, password },
      })

    // Act
    const good = await signIn(PASSWORD)
    const bad = await signIn('wrong password')
    await browser.call('/phone-number/request-password-reset', { body: { phoneNumber: NUMBER } })
    const reset = await browser.json('/phone-number/reset-password', {
      body: { phoneNumber: NUMBER, otp: ctx.lastCode(), newPassword: 'a brand new passphrase' },
    })
    const after = await signIn('a brand new passphrase')

    // Assert
    expect(good.status).toBe(200)
    expect(bad.data.code).toBe('INVALID_PHONE_NUMBER_OR_PASSWORD')
    expect(ctx.sent.at(-1)?.purpose).toBe('reset-password')
    expect(reset.data).toEqual({ status: true })
    expect(after.status).toBe(200)
  })

  it('locks the number after ten wrong passwords until the password is reset', async () => {
    // Arrange
    const ctx = setup()
    const browser = await signedUp(ctx.auth)
    await browser.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    await browser.call('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: ctx.lastCode() },
    })
    const signIn = (password: string) =>
      new Browser(ctx.auth).json<{ code?: string }>('/sign-in/phone-number', {
        body: { phoneNumber: NUMBER, password },
      })
    for (let i = 0; i < 10; i++) await signIn('wrong password')

    // Act
    const locked = await signIn(PASSWORD)
    await browser.call('/phone-number/request-password-reset', { body: { phoneNumber: NUMBER } })
    await browser.call('/phone-number/reset-password', {
      body: { phoneNumber: NUMBER, otp: ctx.lastCode(), newPassword: 'a brand new passphrase' },
    })
    const after = await signIn('a brand new passphrase')

    // Assert
    expect(locked.status).toBe(429)
    expect(after.status).toBe(200)
  })

  it('refuses a reset for a number nobody has verified', async () => {
    // Arrange
    const ctx = setup()

    // Act
    const reset = await new Browser(ctx.auth).json<{ code: string }>(
      '/phone-number/reset-password',
      {
        body: { phoneNumber: NUMBER, otp: '123456', newPassword: 'a brand new passphrase' },
      },
    )

    // Assert
    expect(reset.data.code).toBe('INVALID_OTP')
  })

  it('refuses options without a sender or with a bad code length', () => {
    // Act and Assert
    expect(() => phoneNumber({})).toThrowError(expect.objectContaining({ code: 'INVALID_OPTIONS' }))
    expect(() => phoneNumber({ sendOTP: () => undefined, otpLength: 9 })).toThrowError(
      expect.objectContaining({ code: 'INVALID_OPTIONS' }),
    )
  })
})
