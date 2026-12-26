import type { AuthContext } from '@authward/core'

/** Seconds a failed metadata or JWKS lookup is remembered to prevent fetch amplification. */
const NEGATIVE_TTL_MS = 30_000
const MAX_NEGATIVE_ENTRIES = 500
/** Outbound metadata/JWKS fetch limits per AuthContext to mitigate SSRF/DoS amplification. */
const FETCH_WINDOW_MS = 60_000
const MAX_FETCHES_PER_URL = 5
const MAX_FETCHES_GLOBAL = 60
const MAX_TRACKED_URLS = 500

export type NegativeOutcome = 'invalid' | 'unavailable'

interface NegativeEntry {
  readonly outcome: NegativeOutcome
  readonly expiresAt: number
}

interface FetchGuardState {
  readonly negative: Map<string, NegativeEntry>
  readonly perUrl: Map<string, number[]>
  globalTimes: number[]
}

const states = new WeakMap<AuthContext, FetchGuardState>()

function stateOf(context: AuthContext): FetchGuardState {
  let state = states.get(context)
  if (!state) {
    state = { negative: new Map(), perUrl: new Map(), globalTimes: [] }
    states.set(context, state)
  }
  return state
}

function pruneMap<V>(map: Map<string, V>, expired: (v: V) => boolean, cap: number): void {
  for (const [k, v] of map) if (expired(v)) map.delete(k)
  while (map.size >= cap) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

/** Returns a cached negative outcome for `key` if still fresh, otherwise `null`. */
export function readNegative(context: AuthContext, key: string): NegativeOutcome | null {
  const { negative } = stateOf(context)
  const entry = negative.get(key)
  if (!entry) return null
  if (entry.expiresAt <= context.now().getTime()) {
    negative.delete(key)
    return null
  }
  return entry.outcome
}

/** Negatively caches a failed metadata or JWKS lookup for 30 seconds. */
export function rememberNegative(
  context: AuthContext,
  key: string,
  outcome: NegativeOutcome,
): void {
  const now = context.now().getTime()
  const { negative } = stateOf(context)
  pruneMap(negative, (entry) => entry.expiresAt <= now, MAX_NEGATIVE_ENTRIES)
  negative.set(key, { outcome, expiresAt: now + NEGATIVE_TTL_MS })
}

/**
 * Reserves one outbound fetch slot for `url`. Returns `false` when per-URL or provider-wide
 * outbound fetch limits are exceeded within the rolling 60-second window.
 */
export function allowOutboundFetch(context: AuthContext, url: string): boolean {
  const now = context.now().getTime()
  const cutoff = now - FETCH_WINDOW_MS
  const state = stateOf(context)
  state.globalTimes = state.globalTimes.filter((t) => t > cutoff)
  if (state.globalTimes.length >= MAX_FETCHES_GLOBAL) return false
  const recent = (state.perUrl.get(url) ?? []).filter((t) => t > cutoff)
  if (recent.length >= MAX_FETCHES_PER_URL) return false
  if (!state.perUrl.has(url) && state.perUrl.size >= MAX_TRACKED_URLS)
    pruneMap(state.perUrl, (times) => times.every((t) => t <= cutoff), MAX_TRACKED_URLS)
  recent.push(now)
  state.perUrl.set(url, recent)
  state.globalTimes.push(now)
  return true
}
