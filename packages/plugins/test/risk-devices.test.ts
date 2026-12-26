import { emitEvent } from '@authward/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { admin } from '../src/admin/plugin'
import { cloudflareGeo } from '../src/risk-checks/geo'
import { riskChecks } from '../src/risk-checks/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, PASSWORD, pluginAuth, proveSession, signedUp, signIn } from './fixtures/harness'

const CHROME = { 'user-agent': 'Chrome on Windows', 'x-real-ip': '198.51.100.7' }
const quiet = {
  rateLimit: { enabled: false },
  emailAndPassword: { enabled: true, lockout: false as const },
}

function setup() {
  return pluginAuth(
    [
      twoFactor({ otp: { sendCode: () => undefined } }),
      riskChecks({ geo: cloudflareGeo({ trustHeaders: true }) }),
      admin(),
    ],
    quiet,
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-24T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('which devices risk checks know', () => {
  it('does not take a browser for a known one because it sends the same user agent', async () => {
    // Arrange
    const { auth } = setup()
    await signedUp(auth, CHROME)

    // Act
    const copy = await signIn(new Browser(auth, CHROME))

    // Assert
    expect(copy.data.challenge).toBe('email-otp')
  })

  it('knows a browser again after an update changed its user agent', async () => {
    // Arrange
    const { auth } = setup()
    const laptop = await signedUp(auth, CHROME)
    await laptop.call('/sign-out', { post: true })
    laptop.headers['user-agent'] = 'Chrome 200 on Windows'

    // Act
    const again = await signIn(laptop)

    // Assert
    expect(again.data).toHaveProperty('session')
  })

  it('keeps the history of real sign-ins through a hundred wrong passwords', async () => {
    // Arrange
    const { auth } = setup()
    await signedUp(auth, CHROME)
    const context = await auth.$context
    const user = await context.store.findOne<{ id: string }>('user', [])
    const attacker = new Browser(auth, { 'x-real-ip': '203.0.113.9' })
    for (let i = 0; i < 101; i++) {
      vi.advanceTimersByTime(60_000)
      await emitEvent({ context }, { type: 'sign-in.failed', userId: user?.id ?? null })
    }
    vi.advanceTimersByTime(3_600_000)

    // Act
    const answer = await signIn(attacker)

    // Assert
    expect(answer.data.challenge).toBe('email-otp')
  })

  it('lets a user an admin created sign in from their own device', async () => {
    // Arrange
    const { auth } = setup()
    const boss = await signedUp(auth, CHROME)
    const { store } = await auth.$context
    await store.updateMany('user', [], { role: 'admin' })
    await proveSession(auth, boss)
    const created = await boss.json('/admin/create-user', {
      body: { name: 'Bo', email: 'bo@example.com', password: PASSWORD },
    })
    const bo = new Browser(auth, { 'user-agent': 'Safari on iPhone' })

    // Act
    const first = await bo.json('/sign-in/email', {
      body: { email: 'bo@example.com', password: PASSWORD },
    })

    // Assert
    expect(created.status).toBe(200)
    expect(first.data).toHaveProperty('session')
  })

  it('warns at start-up when nobody could answer a challenge', async () => {
    // Arrange
    const lines: string[] = []
    const logger = { log: (_level: string, message: string) => void lines.push(message) }
    const withSender = [twoFactor({ otp: { sendCode: () => undefined } }), riskChecks()]

    // Act
    await pluginAuth([twoFactor(), riskChecks()], { logger }).auth.$context
    const warned = lines.filter((line) => line.includes('riskChecks')).length
    await pluginAuth(withSender, { logger }).auth.$context

    // Assert
    expect(warned).toBe(1)
    expect(lines.filter((line) => line.includes('riskChecks'))).toHaveLength(1)
  })
})
