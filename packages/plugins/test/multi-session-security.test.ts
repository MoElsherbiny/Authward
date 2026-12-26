import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { admin } from '../src/admin/plugin'
import { getLastLoginMethod } from '../src/client'
import { multiSession } from '../src/multi-session/plugin'
import { phoneNumber } from '../src/phone-number/plugin'
import { trustedDevices } from '../src/trusted-devices/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, PASSWORD, pluginAuth, proveSession, signedUp, signIn } from './fixtures/harness'
import { codeFor, enableTotp } from './fixtures/two-factor'

const NUMBER = '+14155550123'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-21T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('multi-session impersonation hardening', () => {
  it('never tracks impersonation sessions in ms_* cookies and blocks list-device-sessions while impersonating', async () => {
    // Arrange
    const { auth } = pluginAuth([admin(), multiSession()], { rateLimit: { enabled: false } })
    const boss = new Browser(auth)
    await boss.call('/sign-up/email', {
      body: { name: 'Boss', email: 'boss@example.com', password: PASSWORD },
    })
    const ada = await signedUp(auth)
    const { store } = await auth.$context
    const bossId = (await boss.json<{ user: { id: string } }>('/get-session')).data.user.id
    const adaId = (await ada.json<{ user: { id: string } }>('/get-session')).data.user.id
    await store.update('user', [{ field: 'id', value: bossId }], { role: 'admin' })
    await proveSession(auth, boss)
    const beforeCookies = [...boss.cookies.keys()].filter((k) => k.includes('.ms_'))

    // Act
    const imp = await boss.call('/admin/impersonate-user', { body: { userId: adaId } })
    const duringCookies = [...boss.cookies.keys()].filter((k) => k.includes('.ms_'))
    const listedDuring = await boss.json<{ code: string }>('/multi-session/list-device-sessions')
    await boss.call('/admin/stop-impersonating', { post: true })
    const listedAfter = await boss.json<{ sessions: { user: { email: string } }[] }>(
      '/multi-session/list-device-sessions',
    )

    // Assert
    expect(imp.status).toBe(200)
    expect(duringCookies).toEqual(beforeCookies)
    expect(listedDuring.status).toBe(403)
    expect(listedDuring.data.code).toBe('IMPERSONATION_FORBIDDEN')
    expect(listedAfter.data.sessions.map((s) => s.user.email)).toEqual(['boss@example.com'])
  })
})

describe('trusted-devices phone & option hardening', () => {
  it('forgets trusted devices on phone-number.verified and invalidates stamp on phone change', async () => {
    // Arrange
    const phoneCodes: string[] = []
    const { auth } = pluginAuth(
      [
        trustedDevices(),
        twoFactor(),
        phoneNumber({ sendOTP: ({ code }) => void phoneCodes.push(code) }),
      ],
      { rateLimit: { enabled: false } },
    )
    const ada = await signedUp(auth)
    const { totpURI } = await enableTotp(ada)
    const laptop = new Browser(auth, { 'user-agent': 'Laptop' })
    await signIn(laptop)
    vi.advanceTimersByTime(30_000)
    await laptop.call('/two-factor/verify', {
      body: { code: await codeFor(totpURI), trustDevice: true },
    })
    await laptop.call('/sign-out', { post: true })

    // Act 1: verify a phone number (triggers phone-number.verified event)
    vi.advanceTimersByTime(30_000)
    await ada.call('/two-factor/step-up', { body: { code: await codeFor(totpURI) } })
    await ada.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    await ada.call('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: phoneCodes.at(-1) },
    })
    const afterVerify = await signIn(laptop)

    // Act 2: trust again, then mutate phoneNumber directly in DB (simulating missed event)
    vi.advanceTimersByTime(30_000)
    await laptop.call('/two-factor/verify', {
      body: { code: await codeFor(totpURI), trustDevice: true },
    })
    await laptop.call('/sign-out', { post: true })
    const { store } = await auth.$context
    await store.updateMany('user', [], { phoneNumber: '+14155550199' })
    const afterDirectChange = await signIn(laptop)

    // Assert
    expect(afterVerify.data.challenge).toBe('totp')
    expect(afterDirectChange.data.challenge).toBe('totp')
  })

  it('rejects invalid days or maxPerUser options at startup', () => {
    expect(() => trustedDevices({ days: 0 })).toThrow(/days/)
    expect(() => trustedDevices({ days: Number.NaN })).toThrow(/days/)
    expect(() => trustedDevices({ days: Number.POSITIVE_INFINITY })).toThrow(/days/)
    expect(() => trustedDevices({ maxPerUser: 0 })).toThrow(/maxPerUser/)
    expect(() => trustedDevices({ maxPerUser: -1 })).toThrow(/maxPerUser/)
    expect(() => trustedDevices({ maxPerUser: 1.5 })).toThrow(/maxPerUser/)
  })
})

describe('getLastLoginMethod client hardening', () => {
  it('returns null instead of throwing URIError on malformed cookies or invalid names', () => {
    expect(getLastLoginMethod('authward.last_login_method=%E0%A4%A')).toBeNull()
    expect(getLastLoginMethod('authward.last_login_method=<script>')).toBeNull()
    expect(getLastLoginMethod(`authward.last_login_method=${'a'.repeat(65)}`)).toBeNull()
    expect(getLastLoginMethod('authward.last_login_method=email-password')).toBe('email-password')
  })
})
