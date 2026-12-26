import { describe, expect, it } from 'vitest'
import { riskChecks } from '../src/risk-checks/plugin'
import { type RiskInput, scoreRisk } from '../src/risk-checks/score'
import { resolveRiskChecks } from '../src/risk-checks/settings'
import { Browser, PASSWORD, pluginAuth, signedUp } from './fixtures/harness'

const NOW = new Date('2026-12-20T10:00:00Z')
const CAIRO = { country: 'EG', latitude: 30.04, longitude: 31.24 }
const settings = resolveRiskChecks({})

const baseInput = (patch: Partial<RiskInput> = {}): RiskInput => ({
  hasHistory: true,
  knownDevice: false,
  geo: CAIRO,
  knownCountries: new Set(['EG']),
  last: { geo: CAIRO, at: new Date(NOW.getTime() - 3_600_000) },
  now: NOW,
  failures: 0,
  ipReputation: 0,
  ...patch,
})

describe('risk-checks security hardening', () => {
  it.each([
    [{ thresholds: { challenge: Number.NaN } }, /thresholds/],
    [{ thresholds: { block: Number.POSITIVE_INFINITY } }, /thresholds/],
    [{ impossibleTravel: { maxSpeedKmh: Number.POSITIVE_INFINITY } }, /maxSpeedKmh/],
    [{ impossibleTravel: { maxSpeedKmh: Number.NaN } }, /maxSpeedKmh/],
    [{ weights: { newDevice: Number.NaN } }, /weights/],
    [{ weights: { ipReputation: Number.POSITIVE_INFINITY } }, /weights/],
    [{ weights: { newCountry: -5 } }, /weights/],
    [{ failureWindow: Number.NaN }, /failureWindow/],
    [{ failureWindow: Number.POSITIVE_INFINITY }, /failureWindow/],
    [{ historySize: Number.POSITIVE_INFINITY }, /historySize/],
    [{ historySize: 0 }, /historySize/],
  ])('rejects non-finite or invalid option %o', (options, message) => {
    expect(() => resolveRiskChecks(options)).toThrow(message)
  })

  it('guards non-finite ipReputation so NaN cannot wipe out other risk signals or force allow', () => {
    // Act
    const nanResult = scoreRisk(baseInput({ ipReputation: Number.NaN }), settings)
    const infResult = scoreRisk(baseInput({ ipReputation: Number.POSITIVE_INFINITY }), settings)

    // Assert
    expect(nanResult).toMatchObject({ score: 40, action: 'challenge' })
    expect(nanResult.signals.ipReputation).toBe(0)
    expect(infResult).toMatchObject({ score: 40, action: 'challenge' })
    expect(infResult.signals.ipReputation).toBe(0)
  })

  it('still blocks or challenges when ipReputation callback returns NaN at sign-in', async () => {
    // Arrange
    const { auth } = pluginAuth([
      riskChecks({
        thresholds: { challenge: 30, block: 40 },
        ipReputation: () => Number.NaN,
      }),
    ])
    await signedUp(auth, { 'x-real-ip': '203.0.113.1' })

    // Act: brand new device (newDevice = 40 -> block) with NaN ipReputation
    const blocked = await new Browser(auth, { 'x-real-ip': '203.0.113.2' }).json<{ code?: string }>(
      '/sign-in/email',
      { body: { email: 'ada@example.com', password: PASSWORD } },
    )

    // Assert
    expect(blocked.status).toBe(403)
    expect(blocked.data.code).toBe('SIGN_IN_BLOCKED')
  })
})
