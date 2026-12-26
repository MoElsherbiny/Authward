import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emailOtp } from '../src/email-otp/plugin'
import type { EmailOtpData } from '../src/email-otp/types'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, pluginAuth, signedUp, signIn } from './fixtures/harness'
import { codeFor, enableTotp } from './fixtures/two-factor'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

/** Signs in on several browsers, then sends one code from all of them at once. */
async function raceCode(auth: ReturnType<typeof pluginAuth>['auth'], code: string) {
  const browsers = [new Browser(auth), new Browser(auth), new Browser(auth)]
  for (const browser of browsers) await signIn(browser)
  const results = await Promise.all(
    browsers.map((browser) => browser.call('/two-factor/verify', { body: { code } })),
  )
  return results.map((result) => result.status)
}

describe('one-time codes sent in parallel', () => {
  it('lets an authenticator code in once, however many requests race', async () => {
    // Arrange
    const { auth } = pluginAuth([twoFactor()])
    const { totpURI } = await enableTotp(await signedUp(auth))
    vi.advanceTimersByTime(60_000)

    // Act
    const statuses = await raceCode(auth, await codeFor(totpURI))

    // Assert
    expect(statuses.filter((status) => status === 200)).toHaveLength(1)
  })

  it('lets a backup code in once, however many requests race', async () => {
    // Arrange
    const { auth } = pluginAuth([twoFactor({ backupCodes: { amount: 3 } })])
    const { backupCodes } = await enableTotp(await signedUp(auth))

    // Act
    const statuses = await raceCode(auth, backupCodes[0] ?? '')

    // Assert
    expect(statuses.filter((status) => status === 200)).toHaveLength(1)
  })

  it('checks no more parallel second-step codes than the challenge allows', async () => {
    // Arrange
    const { auth } = pluginAuth([twoFactor()], { rateLimit: { enabled: false } })
    const { totpURI } = await enableTotp(await signedUp(auth))
    vi.advanceTimersByTime(60_000)
    const right = await codeFor(totpURI)
    const browser = new Browser(auth)
    await signIn(browser)
    const wrong = Array.from({ length: 20 }, (_, i) => String(100000 + i)).filter(
      (c) => c !== right,
    )

    // Act
    const results = await Promise.all(
      [...wrong, right].map((code) => browser.call('/two-factor/verify', { body: { code } })),
    )

    // Assert
    expect(results.map((result) => result.status)).not.toContain(200)
  })

  it('gives parallel guesses no more checks than the allowed tries', async () => {
    // Arrange
    const sent: EmailOtpData[] = []
    const { auth } = pluginAuth(
      [emailOtp({ sendVerificationOTP: (data) => void sent.push(data), allowedAttempts: 3 })],
      { rateLimit: { enabled: false } },
    )
    const browser = new Browser(auth)
    const email = 'ada@example.com'
    await browser.call('/email-otp/send-verification-otp', { body: { email, type: 'sign-in' } })
    const right = sent.at(-1)?.otp ?? ''
    const wrong = Array.from({ length: 30 }, (_, i) => String(100000 + i)).filter(
      (c) => c !== right,
    )
    const tryCode = (otp: string) =>
      browser.call('/sign-in/email-otp', { body: { email, otp, name: 'Ada' } })

    // Act
    const results = await Promise.all([...wrong, right].map(tryCode))

    // Assert
    expect(results.map((result) => result.status)).not.toContain(200)
  })
})
