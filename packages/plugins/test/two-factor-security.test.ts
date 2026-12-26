import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { phoneNumber } from '../src/phone-number/plugin'
import { importTwoFactor } from '../src/two-factor/import'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, pluginAuth, signedUp, signIn } from './fixtures/harness'
import { enableTotp } from './fixtures/two-factor'

const NUMBER = '+14155550123'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('two-factor method downgrade protection', () => {
  it('does not downgrade a TOTP-only user to email-otp or sms on sign-in or step-up', async () => {
    // Arrange
    const emails: string[] = []
    const texts: string[] = []
    const phoneCodes: string[] = []
    const { auth } = pluginAuth(
      [
        phoneNumber({ sendOTP: ({ code }) => void phoneCodes.push(code) }),
        twoFactor({
          otp: { sendCode: ({ code }) => void emails.push(code) },
          sms: { sendCode: ({ code }) => void texts.push(code) },
          stepUp: true,
        }),
      ],
      { rateLimit: { enabled: false } },
    )
    const ada = await signedUp(auth)
    await ada.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    await ada.call('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: phoneCodes.at(-1) },
    })
    await enableTotp(ada)

    // Act: sign in on another browser and attempt email-otp / sms downgrade
    const attacker = new Browser(auth)
    const challenge = await signIn(attacker)
    const sendEmail = await attacker.json<{ code: string }>('/two-factor/send-otp', { post: true })
    const sendSms = await attacker.json<{ code: string }>('/two-factor/send-sms', { post: true })
    const stepEmail = await ada.json<{ code: string }>('/two-factor/step-up/send-code', {
      body: { method: 'email-otp' },
    })
    const stepSms = await ada.json<{ code: string }>('/two-factor/step-up/send-code', {
      body: { method: 'sms' },
    })

    // Assert
    expect(challenge.data).toEqual({ challenge: 'totp', methods: ['totp', 'backup-code'] })
    expect(sendEmail.status).toBe(404)
    expect(sendSms.status).toBe(404)
    expect(stepEmail.status).toBe(404)
    expect(stepSms.status).toBe(404)
    expect(emails).toHaveLength(0)
    expect(texts).toHaveLength(0)
  })

  it('does not downgrade an imported TOTP row to email-otp', async () => {
    // Arrange
    const emails: string[] = []
    const { auth } = pluginAuth(
      [twoFactor({ otp: { sendCode: ({ code }) => void emails.push(code) } })],
      { rateLimit: { enabled: false } },
    )
    const ada = await signedUp(auth)
    const me = (await ada.json<{ user: { id: string } }>('/get-session')).data.user
    const context = await auth.$context
    await importTwoFactor(
      { context, store: context.store, userId: me.id },
      { secret: 'JBSWY3DPEHPK3PXP' },
    )

    // Act
    const browser = new Browser(auth)
    const challenge = await signIn(browser)
    const sendEmail = await browser.json('/two-factor/send-otp', { post: true })

    // Assert
    expect(challenge.data).toEqual({ challenge: 'totp', methods: ['totp'] })
    expect(sendEmail.status).toBe(404)
    expect(emails).toHaveLength(0)
  })

  it('rejects out-of-range or non-finite option bounds at startup', () => {
    // Act and Assert
    const sendCode = () => undefined
    expect(() => twoFactor({ totp: { digits: 7 as 6 } })).toThrow(/digits/)
    expect(() => twoFactor({ totp: { period: 0 } })).toThrow(/period/)
    expect(() => twoFactor({ totp: { period: 14 } })).toThrow(/period/)
    expect(() => twoFactor({ totp: { period: 121 } })).toThrow(/period/)
    expect(() => twoFactor({ totp: { period: Number.NaN } })).toThrow(/period/)
    expect(() => twoFactor({ otp: { sendCode, length: 0 } })).toThrow(/length/)
    expect(() => twoFactor({ otp: { sendCode, length: 5 } })).toThrow(/length/)
    expect(() => twoFactor({ otp: { sendCode, length: 11 } })).toThrow(/length/)
    expect(() => twoFactor({ otp: { sendCode, expiresIn: 59 } })).toThrow(/expiresIn/)
    expect(() => twoFactor({ otp: { sendCode, expiresIn: 901 } })).toThrow(/expiresIn/)
    expect(() => twoFactor({ otp: { sendCode, expiresIn: Number.POSITIVE_INFINITY } })).toThrow(
      /expiresIn/,
    )
    expect(() => twoFactor({ backupCodes: { amount: 0 } })).toThrow(/amount/)
    expect(() => twoFactor({ backupCodes: { amount: 21 } })).toThrow(/amount/)
    expect(() => twoFactor({ stepUp: { maxAge: Number.POSITIVE_INFINITY } })).toThrow(/maxAge/)
  })
})
