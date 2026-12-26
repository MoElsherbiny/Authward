import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'
import { codeFor, enableTotp } from './fixtures/two-factor'

const sent: { email: string; code: string }[] = []
const sendCode = ({ email, code }: { email: string; code: string }) =>
  void sent.push({ email, code })

function setup(options: Parameters<typeof twoFactor>[0] = {}) {
  return pluginAuth([twoFactor(options)])
}

beforeEach(() => {
  sent.length = 0
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('two-factor with an authenticator app', () => {
  it('asks for a code after the password once it is on, then signs in with it', async () => {
    // Arrange
    const { auth, events } = setup()
    const { totpURI } = await enableTotp(await signedUp(auth))
    vi.advanceTimersByTime(60_000)
    const browser = new Browser(auth)

    // Act
    const first = await signIn(browser)
    const verified = await browser.json('/two-factor/verify', {
      body: { code: await codeFor(totpURI) },
    })

    // Assert
    expect(first.data).toEqual({ challenge: 'totp', methods: ['totp', 'backup-code'] })
    expect(browser.has('session_token')).toBe(true)
    expect(verified.status).toBe(200)
    expect(events.map((e) => e.type)).toEqual(
      expect.arrayContaining(['two-factor.enabled', 'sign-in.challenged', 'sign-in.succeeded']),
    )
  })

  it('refuses the same code twice, even inside its time window', async () => {
    // Arrange
    const { auth } = setup()
    const { totpURI } = await enableTotp(await signedUp(auth))
    vi.advanceTimersByTime(30_000)
    const code = await codeFor(totpURI)
    const one = new Browser(auth)
    await signIn(one)
    await one.call('/two-factor/verify', { body: { code } })
    const two = new Browser(auth)
    await signIn(two)

    // Act
    const again = await two.json('/two-factor/verify', { body: { code } })

    // Assert
    expect(again.status).toBe(401)
    expect(again.data.code).toBe('INVALID_TWO_FACTOR_CODE')
  })

  it('accepts each backup code once', async () => {
    // Arrange
    const { auth } = setup({ backupCodes: { amount: 3 } })
    const { backupCodes } = await enableTotp(await signedUp(auth))
    const code = backupCodes[0] ?? ''

    // Act
    const one = new Browser(auth)
    await signIn(one)
    const used = await one.call('/two-factor/verify', { body: { code } })
    const two = new Browser(auth)
    await signIn(two)
    const reused = await two.call('/two-factor/verify', { body: { code, method: 'backup-code' } })

    // Assert
    expect(backupCodes).toHaveLength(3)
    expect(code).toMatch(/^[a-z0-9]{5}-[a-z0-9]{5}$/)
    expect(used.status).toBe(200)
    expect(reused.status).toBe(401)
  })

  it('locks the challenge on the fifth wrong code', async () => {
    // Arrange
    const { auth } = setup()
    await enableTotp(await signedUp(auth))
    const browser = new Browser(auth)
    await signIn(browser)
    const statuses: number[] = []

    // Act
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(4_000) // stays under the plugin's 3-per-10-seconds limit
      statuses.push((await browser.call('/two-factor/verify', { body: { code: '000000' } })).status)
    }

    // Assert
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 403])
    expect(statuses[5]).not.toBe(200)
  })

  it('refuses to confirm a wrong code and to start without the password', async () => {
    // Arrange
    const { auth } = setup()
    const browser = await signedUp(auth)
    vi.advanceTimersByTime(25 * 3_600_000) // older than a day, so no longer fresh

    // Act
    const noPassword = await browser.json('/two-factor/enable', { body: {} })
    await browser.call('/two-factor/enable', { body: { password: PASSWORD } })
    const wrong = await browser.call('/two-factor/confirm', { body: { code: '123456' } })

    // Assert
    expect(noPassword.data.code).toBe('SESSION_NOT_FRESH')
    expect(wrong.status).toBe(401)
  })

  it('turns off, replaces backup codes, and hides TOTP URI after confirmation', async () => {
    // Arrange
    const { auth } = setup()
    const browser = await signedUp(auth)
    const started = await browser.json<{ totpURI: string; backupCodes: string[] }>(
      '/two-factor/enable',
      { body: { password: PASSWORD } },
    )
    const beforeConfirm = await browser.json<{ totpURI: string }>('/two-factor/get-totp-uri', {
      body: { password: PASSWORD },
    })
    await browser.json('/two-factor/confirm', {
      body: { code: await codeFor(started.data.totpURI) },
    })
    const { backupCodes } = started.data

    // Act
    const fresh = await browser.json<{ backupCodes: string[] }>(
      '/two-factor/generate-backup-codes',
      { body: { password: PASSWORD } },
    )
    const afterConfirm = await browser.json<{ code: string }>('/two-factor/get-totp-uri', {
      body: { password: PASSWORD },
    })
    await browser.call('/two-factor/disable', { body: { password: PASSWORD } })
    const after = await signIn(new Browser(auth))
    const regenerate = await browser.call('/two-factor/generate-backup-codes', {
      body: { password: PASSWORD },
    })

    // Assert
    expect(beforeConfirm.data.totpURI).toMatch(/^otpauth:\/\/totp\//)
    expect(afterConfirm.status).toBe(404)
    expect(fresh.data.backupCodes).not.toEqual(backupCodes)
    expect(after.data.session).toBeDefined()
    expect(regenerate.status).toBe(400)
  })
})

describe('two-factor with email codes', () => {
  it('emails a code on sign-in and accepts it once', async () => {
    // Arrange
    const { auth } = setup({ method: 'email-otp', otp: { sendCode } })
    const signedIn = await signedUp(auth)
    await signedIn.call('/two-factor/enable', { body: { password: PASSWORD } })
    const browser = new Browser(auth)

    // Act
    const first = await signIn(browser)
    const code = sent.at(-1)?.code ?? ''
    const verified = await browser.call('/two-factor/verify', { body: { code } })

    // Assert
    expect(first.data.challenge).toBe('email-otp')
    expect(sent.at(-1)?.email).toBe('ada@example.com')
    expect(code).toMatch(/^\d{6}$/)
    expect(verified.status).toBe(200)
  })

  it('sends a new code on request and refuses an expired one', async () => {
    // Arrange
    const { auth } = setup({ method: 'email-otp', otp: { sendCode, expiresIn: 60 } })
    const signedIn = await signedUp(auth)
    await signedIn.call('/two-factor/enable', { body: { password: PASSWORD } })
    const browser = new Browser(auth)
    await signIn(browser)

    // Act
    const resend = await browser.call('/two-factor/send-otp', { post: true })
    const code = sent.at(-1)?.code ?? ''
    vi.advanceTimersByTime(61_000)
    const late = await browser.call('/two-factor/verify', { body: { code, method: 'email-otp' } })

    // Assert
    expect(resend.status).toBe(200)
    expect(sent).toHaveLength(2)
    expect(late.status).toBe(401)
  })

  it('refuses email-otp without a sendCode function', () => {
    // Act and assert
    expect(() => twoFactor({ method: 'email-otp' })).toThrow(/sendCode/)
  })

  it('needs a pending sign-in to verify or resend', async () => {
    // Arrange
    const { auth } = setup({ otp: { sendCode } })
    const browser = new Browser(auth)

    // Act
    const verify = await browser.json('/two-factor/verify', { body: { code: '123456' } })
    const resend = await browser.json('/two-factor/send-otp', { post: true })

    // Assert
    expect(verify.data.code).toBe('CHALLENGE_REQUIRED')
    expect(resend.data.code).toBe('CHALLENGE_REQUIRED')
  })
})
