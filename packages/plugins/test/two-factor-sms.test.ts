import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { phoneNumber } from '../src/phone-number/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import type { SendSmsData, TwoFactorOptions } from '../src/two-factor/types'
import { Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'

const NUMBER = '+14155550123'

function setup(options: TwoFactorOptions = {}) {
  const texts: SendSmsData[] = []
  const phoneCodes: string[] = []
  const { auth } = pluginAuth(
    [
      phoneNumber({ sendOTP: ({ code }) => void phoneCodes.push(code) }),
      twoFactor({ method: 'sms', sms: { sendCode: (data) => void texts.push(data) }, ...options }),
    ],
    { user: { changeEmail: { enabled: true }, deleteUser: { enabled: true } } },
  )
  return { auth, texts, lastText: (): string => texts.at(-1)?.code ?? '', phoneCodes }
}

/** Signs Ada up, verifies her phone number and turns on text message codes. */
async function smsUser(ctx: ReturnType<typeof setup>) {
  const browser = await signedUp(ctx.auth)
  await browser.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
  await browser.call('/phone-number/verify', {
    body: { phoneNumber: NUMBER, code: ctx.phoneCodes.at(-1) },
  })
  const enabled = await browser.json<{ backupCodes: string[] }>('/two-factor/enable', {
    body: { password: PASSWORD, method: 'sms' },
  })
  return { browser, backupCodes: enabled.data.backupCodes }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('two-factor by text message', () => {
  it('texts a code after the password and signs in with it', async () => {
    // Arrange
    const ctx = setup()
    await smsUser(ctx)
    const browser = new Browser(ctx.auth)

    // Act
    const first = await signIn(browser)
    const verified = await browser.json('/two-factor/verify', { body: { code: ctx.lastText() } })

    // Assert
    expect(first.data).toEqual({ challenge: 'sms', methods: ['sms', 'backup-code'] })
    expect(ctx.texts[0]).toMatchObject({ phoneNumber: NUMBER, expiresIn: 300 })
    expect(verified.status).toBe(200)
  })

  it('refuses a replayed text code and one that has expired', async () => {
    // Arrange
    const ctx = setup()
    await smsUser(ctx)
    const one = new Browser(ctx.auth)
    await signIn(one)
    const code = ctx.lastText()
    await one.call('/two-factor/verify', { body: { code } })
    const two = new Browser(ctx.auth)
    await signIn(two)
    vi.advanceTimersByTime(301_000)

    // Act
    const replayed = await two.json('/two-factor/verify', { body: { code, method: 'sms' } })
    const expired = await two.json('/two-factor/verify', { body: { code: ctx.lastText() } })

    // Assert
    expect(replayed.data.code).toBe('INVALID_TWO_FACTOR_CODE')
    expect(expired.data.code).toBe('INVALID_TWO_FACTOR_CODE')
  })

  it('sends a new text on request during the challenge', async () => {
    // Arrange
    const ctx = setup()
    await smsUser(ctx)
    const browser = new Browser(ctx.auth)
    await signIn(browser)

    // Act
    const resent = await browser.json('/two-factor/send-sms', { post: true })
    const verified = await browser.call('/two-factor/verify', { body: { code: ctx.lastText() } })

    // Assert
    expect(resent.data).toEqual({ status: true })
    expect(ctx.texts).toHaveLength(2)
    expect(verified.status).toBe(200)
  })

  it('turns text codes on only for a verified number', async () => {
    // Arrange
    const ctx = setup()
    const browser = await signedUp(ctx.auth)

    // Act
    const enabled = await browser.json('/two-factor/enable', {
      body: { password: PASSWORD, method: 'sms' },
    })

    // Assert
    expect(enabled.data.code).toBe('FEATURE_DISABLED')
  })

  it('checks its options', () => {
    // Act
    const noSender = () => twoFactor({ method: 'sms' })
    const badAge = () => twoFactor({ stepUp: { maxAge: 0 } })

    // Assert
    expect(noSender).toThrow('sms.sendCode')
    expect(badAge).toThrow('stepUp.maxAge')
  })
})

describe('step-up', () => {
  it('blocks a sensitive route until the second factor is passed again', async () => {
    // Arrange
    const ctx = setup({ stepUp: true })
    const { browser } = await smsUser(ctx)
    const body = { newEmail: 'ada.new@example.com' }

    // Act
    const blocked = await browser.json('/change-email', { body })
    await browser.call('/two-factor/step-up/send-code', { body: { method: 'sms' } })
    const stepped = await browser.json('/two-factor/step-up', { body: { code: ctx.lastText() } })
    const allowed = await browser.json('/change-email', { body })
    vi.advanceTimersByTime(601_000)
    const stale = await browser.json('/change-email', { body })

    // Assert
    expect(blocked.status).toBe(403)
    expect(blocked.data.code).toBe('STEP_UP_REQUIRED')
    expect(stepped.data).toEqual({ status: true })
    expect(allowed.data).toEqual({ status: true })
    expect(stale.data.code).toBe('STEP_UP_REQUIRED')
  })

  it('accepts a backup code and guards only the configured paths', async () => {
    // Arrange
    const ctx = setup({ stepUp: { paths: ['/delete-user'], maxAge: 60 } })
    const { browser, backupCodes } = await smsUser(ctx)

    // Act
    const unguarded = await browser.json('/change-email', { body: { newEmail: 'b@example.com' } })
    const blocked = await browser.json('/delete-user', { body: { password: PASSWORD } })
    await browser.call('/two-factor/step-up', { body: { code: backupCodes[0] } })
    const deleted = await browser.json('/delete-user', { body: { password: PASSWORD } })

    // Assert
    expect(unguarded.status).toBe(200)
    expect(blocked.data.code).toBe('STEP_UP_REQUIRED')
    expect(deleted.status).toBe(200)
  })

  it('stops guessing after five tries', async () => {
    // Arrange
    const ctx = setup({ stepUp: true })
    const { browser } = await smsUser(ctx)
    await browser.call('/two-factor/step-up/send-code', { body: { method: 'sms' } })
    const statuses: number[] = []

    // Act
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(11_000)
      const wrong = await browser.call('/two-factor/step-up', { body: { code: '000000' } })
      statuses.push(wrong.status)
    }
    vi.advanceTimersByTime(11_000)
    const right = await browser.json('/two-factor/step-up', { body: { code: ctx.lastText() } })

    // Assert
    expect(statuses).toEqual([401, 401, 401, 401, 401])
    expect(right.status).toBe(429)
  })

  it('leaves users without two-factor alone', async () => {
    // Arrange
    const ctx = setup({ stepUp: true })
    const browser = await signedUp(ctx.auth)
    const anonymous = new Browser(ctx.auth)

    // Act
    const changed = await browser.json('/change-email', { body: { newEmail: 'c@example.com' } })
    const stepUp = await browser.json('/two-factor/step-up', { body: { code: '123456' } })
    const signedOut = await anonymous.json('/change-email', { body: { newEmail: 'd@example.com' } })

    // Assert
    expect(changed.status).toBe(200)
    expect(stepUp.data.code).toBe('TWO_FACTOR_NOT_ENABLED')
    expect(signedOut.status).toBe(401)
  })
})
