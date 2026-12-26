import type { User } from '@authward/core'

/** Where a request comes from. Any part can be unknown. */
export interface GeoPoint {
  /** ISO 3166-1 alpha-2 code, such as `EG`. */
  readonly country: string | null
  readonly latitude: number | null
  readonly longitude: number | null
}

/** What a geo lookup receives. */
export interface GeoInput {
  readonly headers: Headers
  readonly request: Request | undefined
  readonly ipAddress: string | null
}

/** Finds where a request comes from. Return null when it can't tell. */
export type GeoLookup = (input: GeoInput) => GeoPoint | null | Promise<GeoPoint | null>

/** Points each signal adds to the score. The score is capped at 100. */
export interface RiskWeights {
  /** A browser or app this user never signed in from. Default 40. */
  readonly newDevice: number
  /** A country this user never signed in from. Default 20. */
  readonly newCountry: number
  /** Too far from the last sign-in for the time between them. Default 40. */
  readonly impossibleTravel: number
  /** Each failed password in the failure window. Default 5. */
  readonly failure: number
  /** The most failures can add. Default 20. */
  readonly maxFailures: number
  /** The most IP reputation can add, scaled by what `ipReputation` returns. Default 20. */
  readonly ipReputation: number
}

/** Which signals fired, and the points each added. */
export interface RiskSignals {
  readonly newDevice: number
  readonly newCountry: number
  readonly impossibleTravel: number
  readonly failures: number
  readonly ipReputation: number
}

/** The verdict on one sign-in. */
export interface RiskAssessment {
  /** 0 (no risk) to 100. */
  readonly score: number
  readonly action: 'allow' | 'challenge' | 'block'
  readonly signals: RiskSignals
  readonly geo: GeoPoint | null
}

/** Options for {@link riskChecks}. */
export interface RiskChecksOptions {
  /** Scores at or above `challenge` ask for a second check; at or above `block` refuse. */
  readonly thresholds?: { readonly challenge?: number; readonly block?: number }
  /** How much each signal adds to the risk score. */
  readonly weights?: Partial<RiskWeights>
  /** Fastest believable travel speed. Set `false` to turn the check off. Default 900 km/h. */
  readonly impossibleTravel?: { readonly maxSpeedKmh?: number } | false
  /** Where requests come from. Default {@link cloudflareGeo}. */
  readonly geo?: GeoLookup
  /** How risky an IP is, from 0 (clean) to 1 (known bad). Off by default. */
  readonly ipReputation?: (ipAddress: string) => number | Promise<number>
  /** Seconds failed passwords count for. Default 900. */
  readonly failureWindow?: number
  /** Sign-ins kept per user to compare with, and wrong passwords kept apart. Default 50. */
  readonly historySize?: number
  /** Runs when a sign-in is blocked, for example to email the user. */
  readonly onBlock?: (data: { user: User; assessment: RiskAssessment }) => void | Promise<void>
}

/** Options with defaults filled in. */
export interface ResolvedRiskChecks {
  readonly challengeAt: number
  readonly blockAt: number
  readonly weights: RiskWeights
  readonly maxSpeedKmh: number | null
  readonly geo: GeoLookup
  readonly ipReputation: ((ipAddress: string) => number | Promise<number>) | undefined
  readonly failureWindow: number
  readonly historySize: number
  readonly onBlock: RiskChecksOptions['onBlock']
}

/** One `riskEvent` row: a past sign-in or failed password. */
export interface RiskEventRow {
  readonly id: string
  readonly userId: string
  readonly kind: 'success' | 'failure'
  readonly deviceHash: string | null
  readonly ipAddress: string | null
  readonly country: string | null
  readonly latitude: number | null
  readonly longitude: number | null
  readonly createdAt: Date
  readonly [key: string]: unknown
}
