import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cloudflareGeo } from '../src/risk-checks/geo'
import { riskChecks } from '../src/risk-checks/plugin'
import type { RiskAssessment } from '../src/risk-checks/types'
import { trustedDevices } from '../src/trusted-devices/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, pluginAuth, signedUp, signIn } from './fixtures/harness'

const place = (country: string, lat: number, lon: number, ip: string) => ({
  'cf-ipcountry': country,
  'cf-iplatitude': String(lat),
  'cf-iplongitude': String(lon),
  'x-real-ip': ip,
})
const CAIRO = place('EG', 30.04, 31.24, '198.51.100.7')
const TORONTO = place('CA', 43.65, -79.38, '203.0.113.9')
const LAPTOP = { ...CAIRO, 'user-agent': 'Chrome on macOS' }
const PHONE = { ...CAIRO, 'user-agent': 'Safari on iPhone' }
const STRANGER = { ...TORONTO, 'user-agent': 'Firefox on Windows' }

function setup() {
  const codes: string[] = []
  const blocked: RiskAssessment[] = []
  const { auth, events } = pluginAuth([
    trustedDevices(),
    twoFactor({ otp: { sendCode: ({ code }) => void codes.push(code) } }),
    riskChecks({
      geo: cloudflareGeo({ trustHeaders: true }),
      onBlock: ({ assessment }) => void blocked.push(assessment),
    }),
  ])
  return { auth, events, codes, blocked }
}

const scoreOf = (events: { type: string; detail?: Readonly<Record<string, unknown>> }[]) =>
  events.at(-1)?.detail?.riskScore

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

/** Ada signs up and signs in once on her laptop in Cairo, so there is history. */
async function adaWithHistory() {
  const setupResult = setup()
  const laptop = await signedUp(setupResult.auth, LAPTOP)
  await laptop.call('/sign-out', { post: true })
  vi.advanceTimersByTime(60_000)
  await signIn(laptop)
  return { ...setupResult, laptop }
}

describe('the three demo scenarios, on the real library', () => {
  it('Known laptop: signs straight in with a score of 0', async () => {
    // Arrange
    const { laptop, events } = await adaWithHistory()
    await laptop.call('/sign-out', { post: true })
    vi.advanceTimersByTime(3_600_000)

    // Act
    const result = await signIn(laptop)

    // Assert
    expect(result.data.session).toBeDefined()
    expect(scoreOf(events.filter((e) => e.type === 'sign-in.succeeded'))).toBe(0)
  })

  it('New phone: asks for an emailed code (score 40), then signs in', async () => {
    // Arrange
    const { auth, events, codes } = await adaWithHistory()
    const phone = new Browser(auth, PHONE)
    vi.advanceTimersByTime(3_600_000)

    // Act
    const first = await signIn(phone)
    const challenged = events.filter((e) => e.type === 'sign-in.challenged')
    const verified = await phone.call('/two-factor/verify', { body: { code: codes.at(-1) } })

    // Assert
    expect(first.data).toEqual({ challenge: 'email-otp', methods: ['email-otp'] })
    expect(scoreOf(challenged)).toBe(40)
    expect(verified.status).toBe(200)
  })

  it('Impossible travel: blocks a new device in Toronto 20 minutes later (score 100)', async () => {
    // Arrange
    const { auth, events, blocked } = await adaWithHistory()
    const stranger = new Browser(auth, STRANGER)
    vi.advanceTimersByTime(10 * 60_000)
    for (const _ of [1, 2]) {
      await signIn(stranger, 'wrong password')
      vi.advanceTimersByTime(5 * 60_000)
    }

    // Act
    const result = await stranger.json('/sign-in/email', {
      body: { email: 'ada@example.com', password: 'correct horse battery' },
    })

    // Assert
    expect(result.status).toBe(403)
    expect(result.data.code).toBe('SIGN_IN_BLOCKED')
    expect(blocked[0]?.signals).toEqual({
      newDevice: 40,
      newCountry: 20,
      impossibleTravel: 40,
      failures: 10,
      ipReputation: 0,
    })
    expect(scoreOf(events.filter((e) => e.type === 'sign-in.blocked'))).toBe(100)
  })

  it('forgets failed passwords once the real user signs in', async () => {
    // Arrange
    const { laptop, events } = await adaWithHistory()
    await laptop.call('/sign-out', { post: true })
    for (const _ of [1, 2, 3]) {
      vi.advanceTimersByTime(5_000)
      await signIn(laptop, 'typo')
    }
    vi.advanceTimersByTime(5_000)
    await signIn(laptop)
    await laptop.call('/sign-out', { post: true })
    vi.advanceTimersByTime(5_000)

    // Act
    await signIn(laptop)

    // Assert
    const successes = events.filter((e) => e.type === 'sign-in.succeeded')
    expect(successes.at(-2)?.detail?.riskScore).toBe(15)
    expect(successes.at(-1)?.detail?.riskScore).toBe(0)
  })
})
