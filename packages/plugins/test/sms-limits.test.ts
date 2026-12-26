import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { phoneNumber } from '../src/phone-number/plugin'
import type { PhoneNumberOptions, PhoneOtpData } from '../src/phone-number/types'
import { countryFilter } from '../src/shared/phone-countries'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'

const NUMBER = '+14155550123'
const UNKNOWN = '+14155550199'
type Answer = { code?: string; status?: boolean }

function setup(options: Partial<PhoneNumberOptions> = {}) {
  const sent: PhoneOtpData[] = []
  const texts: string[] = []
  const { auth, events } = pluginAuth(
    [
      phoneNumber({ sendOTP: (data) => void sent.push(data), ...options }),
      twoFactor({ method: 'sms', sms: { sendCode: ({ code }) => void texts.push(code) } }),
    ],
    { rateLimit: { enabled: false } },
  )
  const post = (path: string, body: unknown, browser = new Browser(auth)) =>
    browser.json<Answer>(path, { body })
  /** Adds the number to Ada's account. */
  const verified = async () => {
    const ada = await signedUp(auth)
    await post('/phone-number/send-otp', { phoneNumber: NUMBER }, ada)
    const code = sent.at(-1)?.code
    await post('/phone-number/verify', { phoneNumber: NUMBER, code }, ada)
    return ada
  }
  return { auth, events, sent, texts, post, verified }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-24T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('limits on two-factor texts', () => {
  it('counts second-factor texts and phone codes to one number together', async () => {
    // Arrange
    const { texts, post, verified } = setup({ maxCodesPerHour: 3 })
    const ada = await verified()
    await ada.json('/two-factor/enable', { body: { password: PASSWORD, method: 'sms' } })
    const again = () => post('/two-factor/step-up/send-code', { method: 'sms' }, ada)

    // Act
    const answers = [await again(), await again(), await again()]
    vi.advanceTimersByTime(3_600_001)
    const later = await again()

    // Assert
    expect(answers.map((answer) => answer.data.code)).toEqual([
      undefined,
      undefined,
      'TOO_MANY_CODES',
    ])
    expect(later.status).toBe(200)
    expect(texts).toHaveLength(3)
  })

  it('still offers the other methods when a sign-in can not send its text', async () => {
    // Arrange
    const { auth, texts, verified } = setup({ maxCodesPerHour: 1 })
    const ada = await verified()
    const enabled = await ada.json<{ backupCodes: string[] }>('/two-factor/enable', {
      body: { password: PASSWORD, method: 'sms' },
    })
    const browser = new Browser(auth)

    // Act
    const challenged = await signIn(browser)
    const passed = await browser.json('/two-factor/verify', {
      body: { code: enabled.data.backupCodes[0] },
    })

    // Assert
    expect(challenged.data.methods).toEqual(['sms', 'backup-code'])
    expect(texts).toHaveLength(0)
    expect(passed.status).toBe(200)
  })

  it('caps the codes one user sends to any number, and the codes of the whole app', async () => {
    // Arrange
    const perUser = setup({ maxCodesPerUserPerHour: 2 })
    const ada = await signedUp(perUser.auth)
    const overall = setup({ maxCodesPerHourOverall: 2 })
    const numbers = ['+14155550101', '+14155550102', '+14155550103']
    const all = async (ctx: typeof overall, browser?: Browser) => {
      const answers: (string | undefined)[] = []
      for (const phoneNumber of numbers)
        answers.push((await ctx.post('/phone-number/send-otp', { phoneNumber }, browser)).data.code)
      return answers
    }

    // Act
    const byUser = await all(perUser, ada)
    const byApp = await all(overall)

    // Assert
    expect(byUser).toEqual([undefined, undefined, 'TOO_MANY_CODES'])
    expect(byApp).toEqual([undefined, undefined, 'TOO_MANY_CODES'])
  })
})

describe('numbers with and without an account', () => {
  it('get the same answers to codes, limits, countries and wrong guesses', async () => {
    // Arrange
    const { post, verified } = setup({ maxCodesPerHour: 3 })
    await verified()
    vi.advanceTimersByTime(3_600_001)
    const probe = async (phoneNumber: string) => {
      const answers: (string | undefined)[] = []
      const push = (answer: { data: Answer }) => answers.push(answer.data.code)
      for (const path of ['/phone-number/send-otp', '/phone-number/request-password-reset'])
        push(await post(path, { phoneNumber }))
      for (let i = 0; i < 4; i++)
        push(
          await post('/phone-number/reset-password', {
            phoneNumber,
            otp: '000000',
            newPassword: 'a',
          }),
        )
      for (let i = 0; i < 2; i++) push(await post('/phone-number/send-otp', { phoneNumber }))
      return answers
    }

    // Act
    const known = await probe(NUMBER)
    const unknown = await probe(UNKNOWN)

    // Assert
    expect(known).toEqual([
      undefined,
      undefined,
      'INVALID_OTP',
      'INVALID_OTP',
      'TOO_MANY_ATTEMPTS',
      'INVALID_OTP',
      undefined,
      'TOO_MANY_CODES',
    ])
    expect(unknown).toEqual(known)
  })

  it('reports wrong codes from strangers, but not a typo while adding a number', async () => {
    // Arrange
    const { auth, events, post, verified } = setup()
    await verified()
    const bo = new Browser(auth)
    await post('/sign-up/email', { name: 'Bo', email: 'bo@example.com', password: PASSWORD }, bo)
    const failures = () => events.filter((event) => event.type === 'sign-in.failed')

    // Act
    await post('/phone-number/verify', { phoneNumber: UNKNOWN, code: '000000' }, bo)
    const typo = failures().length
    await post('/phone-number/verify', { phoneNumber: NUMBER, code: '000000' })

    // Assert
    expect(typo).toBe(0)
    expect(failures()).toEqual([
      expect.objectContaining({
        userId: expect.any(String) as string,
        detail: { method: 'phone-number', purpose: 'sign-in' },
      }),
    ])
  })
})

describe('allowedCountries', () => {
  const allowed = (entries: string[], number: string) => countryFilter(entries)(number)

  it.each([
    [['+1'], '+14155550123', true],
    [['+1'], '+14165550123', true],
    [['+1'], '+18765550123', false],
    [['+1'], '+18095550123', false],
    [['+1'], '+19005550123', false],
    [['+1', '+1876'], '+18765550123', true],
    [['+1', 'JM'], '+18765550123', true],
    [['US'], '+14165550123', false],
    [['CA'], '+14165550123', true],
    [['+44'], '+447781123456', false],
    [['+44'], '+447911223456', true],
    [['+44'], '+447400123456', true],
    [['GB'], '+447012345678', false],
    [['GB', 'JE'], '+447797123456', true],
    [['RU'], '+77011234567', false],
    [['KZ'], '+77011234567', true],
    [['EG', 'DE'], '+201001234567', true],
    [['EG', 'DE'], '+33612345678', false],
  ])('%j with %s is %s', (entries, number, expected) => {
    // Act and Assert
    expect(allowed(entries, number)).toBe(expected)
  })

  it('refuses an entry that is neither a country nor a prefix', () => {
    // Act and Assert
    for (const entry of ['XX', 'usa', '1', '+'])
      expect(() => phoneNumber({ sendOTP: () => undefined, allowedCountries: [entry] })).toThrow(
        'allowedCountries',
      )
  })
})
