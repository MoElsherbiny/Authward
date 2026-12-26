import { distanceKm } from './geo'
import type { GeoPoint, ResolvedRiskChecks, RiskAssessment, RiskSignals } from './types'

/** The facts a score is built from. */
export interface RiskInput {
  /** False when no device of the user is on record yet, so there is nothing to compare. */
  readonly hasHistory: boolean
  /** Seen this browser before, or it is a trusted device. */
  readonly knownDevice: boolean
  readonly geo: GeoPoint | null
  /** Countries of earlier sign-ins. Empty means no country is known yet. */
  readonly knownCountries: ReadonlySet<string>
  /** The last successful sign-in with a location, if any. */
  readonly last: { readonly geo: GeoPoint; readonly at: Date } | null
  readonly now: Date
  /** Failed passwords in the failure window. */
  readonly failures: number
  /** 0 (clean) to 1 (known bad). */
  readonly ipReputation: number
}

/** Ignore jumps shorter than this: city-level geo data is rough. */
const MIN_TRAVEL_KM = 100

/** True when getting from the last sign-in to here would need a faster speed than allowed. */
export function isImpossibleTravel(input: RiskInput, maxSpeedKmh: number | null): boolean {
  if (maxSpeedKmh === null || !input.geo || !input.last) return false
  const km = distanceKm(input.last.geo, input.geo)
  if (km === null || km < MIN_TRAVEL_KM) return false
  const hours = Math.max((input.now.getTime() - input.last.at.getTime()) / 3_600_000, 1 / 60)
  return km / hours > maxSpeedKmh
}

function signalsFor(input: RiskInput, settings: ResolvedRiskChecks): RiskSignals {
  const w = settings.weights
  const country = input.geo?.country ?? null
  const known = input.knownCountries
  const newCountry = known.size > 0 && country !== null && !known.has(country)
  const rawReputation = Number.isFinite(input.ipReputation) ? input.ipReputation : 0
  const clamp = Math.min(Math.max(rawReputation, 0), 1)
  const failures = Number.isFinite(input.failures) && input.failures > 0 ? input.failures : 0
  return {
    newDevice: input.hasHistory && !input.knownDevice ? w.newDevice : 0,
    newCountry: newCountry ? w.newCountry : 0,
    impossibleTravel: isImpossibleTravel(input, settings.maxSpeedKmh) ? w.impossibleTravel : 0,
    failures: Math.min(failures * w.failure, w.maxFailures),
    ipReputation: Math.round(clamp * w.ipReputation),
  }
}

/**
 * Scores a sign-in from 0 to 100 and picks an action. Pure, so it is easy to test and
 * to explain: every point comes from one named signal.
 */
export function scoreRisk(input: RiskInput, settings: ResolvedRiskChecks): RiskAssessment {
  const signals = signalsFor(input, settings)
  const total = Object.values(signals).reduce((sum, points) => sum + points, 0)
  const score = Math.min(100, total)
  const action =
    score >= settings.blockAt ? 'block' : score >= settings.challengeAt ? 'challenge' : 'allow'
  return { score, action, signals, geo: input.geo }
}
