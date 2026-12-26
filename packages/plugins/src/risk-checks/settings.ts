import { AuthwardError } from '@authward/core'
import { cloudflareGeo } from './geo'
import type { ResolvedRiskChecks, RiskChecksOptions, RiskWeights } from './types'

/** Default points per signal. Three strong signals together reach the block line. */
export const DEFAULT_WEIGHTS: RiskWeights = {
  newDevice: 40,
  newCountry: 20,
  impossibleTravel: 40,
  failure: 5,
  maxFailures: 20,
  ipReputation: 20,
}

const invalid = (message: string): AuthwardError =>
  new AuthwardError('BAD_REQUEST', { message: `Invalid option riskChecks.${message}` })

function checkWeights(weights: RiskWeights): RiskWeights {
  for (const [name, value] of Object.entries(weights)) {
    if (!Number.isFinite(value) || value < 0)
      throw invalid(`weights.${name}: use a non-negative finite number.`)
  }
  return weights
}

function checkThresholds(challengeAt: number, blockAt: number): void {
  const finite = Number.isFinite(challengeAt) && Number.isFinite(blockAt)
  if (!finite || !(challengeAt > 0 && challengeAt <= blockAt && blockAt <= 100))
    throw invalid('thresholds: use 0 < challenge <= block <= 100.')
}

function checkTravel(travel: RiskChecksOptions['impossibleTravel']): number | null {
  if (travel === false) return null
  const maxSpeedKmh = travel?.maxSpeedKmh ?? 900
  if (!Number.isFinite(maxSpeedKmh) || maxSpeedKmh <= 0)
    throw invalid('impossibleTravel.maxSpeedKmh: use a positive finite number.')
  return maxSpeedKmh
}

/** Fills in defaults and checks the options. */
export function resolveRiskChecks(options: RiskChecksOptions): ResolvedRiskChecks {
  const challengeAt = options.thresholds?.challenge ?? 30
  const blockAt = options.thresholds?.block ?? 80
  checkThresholds(challengeAt, blockAt)
  const maxSpeedKmh = checkTravel(options.impossibleTravel)
  const weights = checkWeights({ ...DEFAULT_WEIGHTS, ...options.weights })
  const failureWindow = options.failureWindow ?? 900
  if (!Number.isFinite(failureWindow) || failureWindow <= 0)
    throw invalid('failureWindow: use a positive finite number.')
  const historySize = options.historySize ?? 50
  if (!Number.isInteger(historySize) || historySize < 1)
    throw invalid('historySize: use a positive whole number.')
  return {
    challengeAt,
    blockAt,
    weights,
    maxSpeedKmh,
    geo: options.geo ?? cloudflareGeo(),
    ipReputation: options.ipReputation,
    failureWindow,
    historySize,
    onBlock: options.onBlock,
  }
}
