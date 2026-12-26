import { describe, expect, it } from 'vitest'
import { cloudflareGeo, distanceKm, headersGeo } from '../src/risk-checks/geo'
import { isImpossibleTravel, type RiskInput, scoreRisk } from '../src/risk-checks/score'
import { resolveRiskChecks } from '../src/risk-checks/settings'

const CAIRO = { country: 'EG', latitude: 30.04, longitude: 31.24 }
const TORONTO = { country: 'CA', latitude: 43.65, longitude: -79.38 }
const NOW = new Date('2026-12-20T10:00:00Z')
const settings = resolveRiskChecks({})

const input = (patch: Partial<RiskInput> = {}): RiskInput => ({
  hasHistory: true,
  knownDevice: true,
  geo: CAIRO,
  knownCountries: new Set(['EG']),
  last: { geo: CAIRO, at: new Date(NOW.getTime() - 3_600_000) },
  now: NOW,
  failures: 0,
  ipReputation: 0,
  ...patch,
})

describe('scoreRisk', () => {
  it('allows a known device in a known country', () => {
    // Act
    const result = scoreRisk(input(), settings)

    // Assert
    expect(result).toMatchObject({ score: 0, action: 'allow' })
  })

  it('asks for a second check on a new device in the usual country', () => {
    // Act
    const result = scoreRisk(input({ knownDevice: false }), settings)

    // Assert
    expect(result).toMatchObject({ score: 40, action: 'challenge' })
    expect(result.signals.newDevice).toBe(40)
  })

  it('blocks a new device in a new country 20 minutes after Cairo, with 2 failures', () => {
    // Arrange
    const last = { geo: CAIRO, at: new Date(NOW.getTime() - 20 * 60_000) }

    // Act
    const result = scoreRisk(
      input({ knownDevice: false, geo: TORONTO, last, failures: 2 }),
      settings,
    )

    // Assert
    expect(result.signals).toEqual({
      newDevice: 40,
      newCountry: 20,
      impossibleTravel: 40,
      failures: 10,
      ipReputation: 0,
    })
    expect(result).toMatchObject({ score: 100, action: 'block' })
  })

  it('scores nothing for device or country when there is no history yet', () => {
    // Act
    const result = scoreRisk(
      input({ hasHistory: false, knownDevice: false, knownCountries: new Set(), last: null }),
      settings,
    )

    // Assert
    expect(result.score).toBe(0)
  })

  it('caps failures and scales IP reputation', () => {
    // Act
    const result = scoreRisk(input({ failures: 9, ipReputation: 0.5 }), settings)

    // Assert
    expect(result.signals.failures).toBe(20)
    expect(result.signals.ipReputation).toBe(10)
    expect(result.score).toBe(30)
    expect(result.action).toBe('challenge')
  })

  it('uses custom thresholds and weights', () => {
    // Arrange
    const strict = resolveRiskChecks({
      thresholds: { challenge: 10, block: 30 },
      weights: { newDevice: 35 },
    })

    // Act
    const result = scoreRisk(input({ knownDevice: false }), strict)

    // Assert
    expect(result).toMatchObject({ score: 35, action: 'block' })
  })
})

describe('impossible travel', () => {
  it('flags Cairo to Toronto in 20 minutes but not in a day', () => {
    // Arrange
    const soon = input({
      geo: TORONTO,
      last: { geo: CAIRO, at: new Date(NOW.getTime() - 1_200_000) },
    })
    const later = input({
      geo: TORONTO,
      last: { geo: CAIRO, at: new Date(NOW.getTime() - 86_400_000) },
    })

    // Act and assert
    expect(isImpossibleTravel(soon, 900)).toBe(true)
    expect(isImpossibleTravel(later, 900)).toBe(false)
    expect(isImpossibleTravel(soon, null)).toBe(false)
  })

  it('ignores short hops and points without coordinates', () => {
    // Arrange
    const giza = { country: 'EG', latitude: 30.01, longitude: 31.21 }
    const noCoords = { country: 'CA', latitude: null, longitude: null }

    // Act and assert
    expect(isImpossibleTravel(input({ geo: giza, last: { geo: CAIRO, at: NOW } }), 900)).toBe(false)
    expect(isImpossibleTravel(input({ geo: noCoords }), 900)).toBe(false)
    expect(distanceKm(CAIRO, noCoords)).toBeNull()
  })

  it('measures Cairo to Toronto at about 9,300 km', () => {
    // Act
    const km = distanceKm(CAIRO, TORONTO) ?? 0

    // Assert
    expect(km).toBeGreaterThan(9_200)
    expect(km).toBeLessThan(9_400)
  })
})

describe('geo lookups', () => {
  const lookupInput = (headers: Record<string, string>, request?: Request) => ({
    headers: new Headers(headers),
    request,
    ipAddress: null,
  })

  it('reads request.cf by default and ignores CF headers unless trustHeaders is enabled', () => {
    // Arrange
    const defaultGeo = cloudflareGeo()
    const trustedGeo = cloudflareGeo({ trustHeaders: true })
    const request = Object.assign(new Request('http://x.test'), {
      cf: { country: 'CA', latitude: '43.65', longitude: '-79.38' },
    })

    // Act
    const ignoredHeaders = defaultGeo(
      lookupInput({ 'cf-ipcountry': 'eg', 'cf-iplatitude': '30.04', 'cf-iplongitude': '31.24' }),
    )
    const fromHeaders = trustedGeo(
      lookupInput({ 'cf-ipcountry': 'eg', 'cf-iplatitude': '30.04', 'cf-iplongitude': '31.24' }),
    )
    const fromCf = defaultGeo(lookupInput({ 'cf-ipcountry': 'EG' }, request))
    const outOfRange = trustedGeo(
      lookupInput({ 'cf-ipcountry': 'EG', 'cf-iplatitude': '91', 'cf-iplongitude': '-181' }),
    )

    // Assert
    expect(ignoredHeaders).toBeNull()
    expect(fromHeaders).toEqual(CAIRO)
    expect(fromCf).toEqual(TORONTO)
    expect(outOfRange).toEqual({ country: 'EG', latitude: null, longitude: null })
  })

  it('treats unknown and Tor countries as no location', () => {
    // Act and assert
    const geo = cloudflareGeo({ trustHeaders: true })
    expect(geo(lookupInput({ 'cf-ipcountry': 'XX' }))).toBeNull()
    expect(geo(lookupInput({ 'cf-ipcountry': 'T1' }))).toBeNull()
    expect(geo(lookupInput({}))).toBeNull()
  })

  it('reads any proxy headers you name', () => {
    // Arrange
    const geo = headersGeo({ country: 'x-country' })

    // Act and assert
    expect(geo(lookupInput({ 'x-country': 'DE' }))).toEqual({
      country: 'DE',
      latitude: null,
      longitude: null,
    })
    expect(geo(lookupInput({ 'x-country': 'Germany' }))).toBeNull()
  })
})

describe('risk options', () => {
  it.each([
    [{ thresholds: { challenge: 90, block: 80 } }, /thresholds/],
    [{ thresholds: { challenge: 0 } }, /thresholds/],
    [{ impossibleTravel: { maxSpeedKmh: 0 } }, /maxSpeedKmh/],
  ])('refuses %o', (options, message) => {
    // Act and assert
    expect(() => resolveRiskChecks(options)).toThrow(message)
  })

  it('can turn impossible travel off', () => {
    // Act and assert
    expect(resolveRiskChecks({ impossibleTravel: false }).maxSpeedKmh).toBeNull()
  })
})
