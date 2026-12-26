/**
 * Risk-based sign-in checks.
 * @packageDocumentation
 */

export {
  type CloudflareGeoOptions,
  cloudflareGeo,
  distanceKm,
  type GeoHeaderNames,
  headersGeo,
} from './geo'
export { riskChecks } from './plugin'
export { type RiskInput, scoreRisk } from './score'
export { DEFAULT_WEIGHTS, resolveRiskChecks } from './settings'
export type {
  GeoInput,
  GeoLookup,
  GeoPoint,
  ResolvedRiskChecks,
  RiskAssessment,
  RiskChecksOptions,
  RiskSignals,
  RiskWeights,
} from './types'
