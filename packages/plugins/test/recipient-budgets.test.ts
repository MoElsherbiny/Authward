import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emailOtp } from '../src/email-otp/plugin'
import type { EmailOtpData, EmailOtpOptions } from '../src/email-otp/types'
import { magicLink } from '../src/magic-link/plugin'
import { Browser, PASSWORD, pluginAuth, signedUp } from './fixtures/harness'

const ADA = 'ada@example.com'
const NOBODY = 'nobody@example.com'
const quiet = { rateLimit: { enabled: false } }
type Answer = { code?: string; status?: boolean }

function codes(
  options: Partial<EmailOtpOptions> = {},
  extra: Parameters<typeof pluginAuth>[1] = {},
) {
  const sent: EmailOtpData[] = []
  const { auth, events } = pluginAuth(
    [emailOtp({ sendVerificationOTP: (data) => void sent.push(data), ...options })],
    { ...quiet, ...extra },
  )
  const browser = new Browser(auth)
  const send = (email: string, type: EmailOtpData['type'] = 'sign-in') =>
    browser.json<Answer>('/email-otp/send-verification-otp', { body: { email, type } })
  const signIn = (email: string, otp: string) =>
    browser.json<Answer>('/sign-in/email-otp', { body: { email, otp } })
  const reset = (email: string, otp: string, password: string) =>
    browser.json<Answer>('/email-otp/reset-password', { body: { email, otp, password } })
  return { auth, events, sent, send, signIn, reset }
}

const wrong = (right: string): string => (right === '000000' ? '111111' : '000000')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-24T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('hourly limits per address', () => {
  it('stops emailing codes past the limit, with the same answer, for that address only', async () => {
    // Arrange
    const { send, sent } = codes({ maxCodesPerHour: 2 })

    // Act
    const answers = [await send(ADA), await send('ADA@example.com '), await send(ADA)]
    await send('bo@example.com')
    vi.advanceTimersByTime(3_600_001)
    await send(ADA)

    // Assert
    expect(answers.map((answer) => answer.data)).toEqual(Array(3).fill({ status: true }))
    expect(sent.map((mail) => mail.email)).toEqual([ADA, ADA, 'bo@example.com', ADA])
  })

  it('stops emailing links past the limit, with the same answer', async () => {
    // Arrange
    const links: string[] = []
    const { auth } = pluginAuth(
      [magicLink({ sendMagicLink: ({ url }) => void links.push(url), maxLinksPerHour: 2 })],
      quiet,
    )
    const ask = () => new Browser(auth).json('/sign-in/magic-link', { body: { email: ADA } })

    // Act
    const answers = [await ask(), await ask(), await ask()]

    // Assert
    expect(answers.map((answer) => answer.data)).toEqual(Array(3).fill({ status: true }))
    expect(links).toHaveLength(2)
  })

  it('refuses limits that are not whole numbers', () => {
    // Act and Assert
    const send = () => undefined
    expect(() => emailOtp({ sendVerificationOTP: send, maxCodesPerHour: 0 })).toThrow('maxCodes')
    expect(() => magicLink({ sendMagicLink: send, maxLinksPerHour: 1.5 })).toThrow('maxLinks')
  })

  it('locks an address after ten wrong codes, however many new codes are sent', async () => {
    // Arrange
    const { send, sent, signIn } = codes({ maxCodesPerHour: 100 })
    const statuses: number[] = []

    // Act
    for (let round = 0; round < 5; round++) {
      await send(ADA)
      for (let guess = 0; guess < 2; guess++)
        statuses.push((await signIn(ADA, wrong(sent.at(-1)?.otp ?? ''))).status)
    }
    await send(ADA)
    const right = await signIn(ADA, sent.at(-1)?.otp ?? '')

    // Assert
    expect(statuses).toEqual(Array(10).fill(400))
    expect(right.status).toBe(429)
  })
})

describe('what the answers give away', () => {
  it('locks a reset code the same way for an address with no account', async () => {
    // Arrange
    const { auth, send, sent, reset } = codes()
    await signedUp(auth)
    const guess = async (email: string) => {
      await send(email, 'forget-password')
      const answers: (string | undefined)[] = []
      for (let i = 0; i < 4; i++)
        answers.push((await reset(email, wrong(sent.at(-1)?.otp ?? ''), PASSWORD)).data.code)
      return answers
    }

    // Act
    const known = await guess(ADA)
    const unknown = await guess(NOBODY)

    // Assert
    expect(known).toEqual(['INVALID_OTP', 'INVALID_OTP', 'TOO_MANY_ATTEMPTS', 'INVALID_OTP'])
    expect(unknown).toEqual(known)
    expect(sent.map((mail) => mail.email)).toEqual([ADA])
  })

  it('checks the code before the password, so password errors tell a stranger nothing', async () => {
    // Arrange
    const { auth, send, sent, reset } = codes(
      {},
      { emailAndPassword: { enabled: true, passwordHistory: 3 } },
    )
    await signedUp(auth)

    // Act
    const short = [await reset(ADA, '000000', 'a'), await reset(NOBODY, '000000', 'a')]
    const current = await reset(ADA, '000000', PASSWORD)
    await send(ADA, 'forget-password')
    const code = sent.at(-1)?.otp ?? ''
    const withCode = [await reset(ADA, code, 'a'), await reset(ADA, code, PASSWORD)]
    const tooWeak = await reset(ADA, code, 'password1234')
    const good = await reset(ADA, code, 'a brand new passphrase')

    // Assert
    expect(short.map((answer) => answer.data.code)).toEqual(['INVALID_OTP', 'INVALID_OTP'])
    expect(current.data.code).toBe('INVALID_OTP')
    expect(withCode.map((a) => a.data.code)).toEqual(['VALIDATION_ERROR', 'PASSWORD_REUSED'])
    expect(tooWeak.status).toBe(400)
    expect(good.data).toEqual({ status: true })
  })

  it('answers ok when the mail provider is down', async () => {
    // Arrange
    const { send } = codes({ sendVerificationOTP: () => Promise.reject(new Error('down')) })

    // Act
    const answer = await send(ADA)

    // Assert
    expect(answer).toEqual({ status: 200, data: { status: true } })
  })

  it('takes as long for an address with no account as for one with an account', async () => {
    // Arrange
    const slow = () => new Promise<void>((resolve) => setTimeout(resolve, 60))
    const { auth, send } = codes({ sendVerificationOTP: slow, disableSignUp: true })
    await signedUp(auth)
    const time = async (email: string) => {
      const startedAt = performance.now()
      await send(email)
      return performance.now() - startedAt
    }

    // Act
    const known = await time(ADA)
    const unknown = await time(NOBODY)

    // Assert
    expect(known).toBeGreaterThan(50)
    expect(unknown).toBeGreaterThan(50)
  })

  it('hands the send to waitUntil when the host has it', async () => {
    // Arrange
    const later: Promise<unknown>[] = []
    let deliver = (): void => undefined
    const mail = new Promise<void>((resolve) => {
      deliver = resolve
    })
    const { send } = codes(
      { sendVerificationOTP: () => mail },
      { advanced: { waitUntil: (work) => void later.push(work) } },
    )

    // Act: the answer comes while the mail is still on its way. If it waited, this would hang.
    const answer = await send(ADA)
    deliver()
    await Promise.all(later)

    // Assert
    expect(answer.status).toBe(200)
    expect(later).toHaveLength(1)
  })
})

describe('events for wrong codes', () => {
  it('reports a wrong code as a failed sign-in', async () => {
    // Arrange
    const { auth, events, send, sent, signIn } = codes()
    await signedUp(auth)
    await send(ADA)

    // Act
    await signIn(ADA, wrong(sent.at(-1)?.otp ?? ''))

    // Assert
    expect(events.at(-1)).toMatchObject({
      type: 'sign-in.failed',
      userId: expect.any(String) as string,
      detail: { method: 'email-otp', purpose: 'sign-in' },
    })
  })
})
