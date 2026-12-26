import { AuthwardError } from '../domain/errors'
import { type FetchFn, fetchJson } from './http'
import { decodeJwt, isSupportedAlgorithm, verifySignature } from './jwt'
import type { IdTokenClaims, ProviderEndpoints } from './types'

/** Seconds of clock difference allowed between Authward and the provider. */
const CLOCK_SKEW = 60
/** How long fetched signing keys are kept, in milliseconds. */
const JWKS_TTL = 60 * 60 * 1000
/** How long old keys may serve while the provider's key endpoint is down, in milliseconds. */
const JWKS_MAX_STALE = 24 * 60 * 60 * 1000
/** Minimum wait before refetching a remote JWKS after an unknown `kid`. */
const JWKS_REFETCH_COOLDOWN = 30 * 1000

interface CachedKeys {
  readonly keys: readonly (JsonWebKey & { kid?: string })[]
  readonly fetchedAt: number
  readonly lastRefetchAt: number
}

const jwksCache = new Map<string, CachedKeys>()

async function loadKeys(
  fetcher: FetchFn,
  uri: string,
  refresh: boolean,
): Promise<CachedKeys['keys'] | null> {
  const cached = jwksCache.get(uri)
  const now = Date.now()
  if (cached && !refresh && now - cached.fetchedAt < JWKS_TTL) return cached.keys
  if (cached && refresh && now - cached.lastRefetchAt < JWKS_REFETCH_COOLDOWN) return null
  let body: Record<string, unknown>
  try {
    body = await fetchJson(fetcher, uri, { method: 'GET' }, 'INVALID_ID_TOKEN')
  } catch (error) {
    // A short outage must not stop sign-ins that the known keys can still check.
    if (cached && !refresh && now - cached.fetchedAt < JWKS_MAX_STALE) return cached.keys
    throw error
  }
  const keys = Array.isArray(body.keys) ? (body.keys as CachedKeys['keys']) : []
  jwksCache.set(uri, {
    keys,
    fetchedAt: now,
    lastRefetchAt: refresh ? now : (cached?.lastRefetchAt ?? 0),
  })
  return keys
}

async function checkSignature(fetcher: FetchFn, jwksUri: string, token: string) {
  const jwt = decodeJwt(token)
  if (!isSupportedAlgorithm(jwt.header.alg)) throw new AuthwardError('INVALID_ID_TOKEN')
  const kid = typeof jwt.header.kid === 'string' ? jwt.header.kid : undefined
  // A key the cache does not know may be new after a key rotation: fetch again once (rate-limited).
  for (const refresh of [false, true]) {
    const keys = await loadKeys(fetcher, jwksUri, refresh)
    if (keys === null) break
    const candidates = keys.filter((key) => kid === undefined || key.kid === kid)
    for (const key of candidates) if (await verifySignature(jwt, key)) return jwt.payload
    if (candidates.length > 0 || kid === undefined) break
  }
  throw new AuthwardError('INVALID_ID_TOKEN')
}

/** What an ID token must match. */
export interface IdTokenCheck {
  readonly endpoints: ProviderEndpoints
  /** Accepted `aud` values: the client id and any extra audiences. */
  readonly audiences: readonly string[]
  /** The nonce sent with the authorization request, when there was one. */
  readonly nonce: string | undefined
  readonly now: Date
  readonly fetch: FetchFn
}

function issuerMatches(endpoints: ProviderEndpoints, claims: IdTokenClaims): boolean {
  const expected = endpoints.issuer
  if (expected === undefined) return false
  return typeof expected === 'function' ? expected(claims.iss, claims) : claims.iss === expected
}

/**
 * OIDC Core §3.1.3.7: with more than one audience, `azp` must be there and be ours. A token
 * that carries a nonce is accepted only with that nonce. In the redirect flow the nonce comes
 * from this browser's sealed cookie, which binds the token to the sign-in. A token posted to
 * `signInSocial` brings its own nonce, which anyone holding the token can read, so there the
 * token itself is accepted only once.
 */
function partyAndNonce(claims: IdTokenClaims, audiences: readonly string[], check: IdTokenCheck) {
  const azp = (claims as { azp?: unknown }).azp
  if (audiences.length > 1 && (typeof azp !== 'string' || !check.audiences.includes(azp)))
    return false
  return check.nonce === undefined ? claims.nonce === undefined : claims.nonce === check.nonce
}

function checkClaims(claims: IdTokenClaims, check: IdTokenCheck): void {
  const now = Math.floor(check.now.getTime() / 1000)
  const audiences = typeof claims.aud === 'string' ? [claims.aud] : claims.aud
  const valid =
    typeof claims.sub === 'string' &&
    claims.sub !== '' &&
    issuerMatches(check.endpoints, claims) &&
    Array.isArray(audiences) &&
    audiences.some((aud) => check.audiences.includes(aud)) &&
    typeof claims.exp === 'number' &&
    claims.exp + CLOCK_SKEW > now &&
    (claims.iat === undefined || claims.iat - CLOCK_SKEW <= now) &&
    partyAndNonce(claims, audiences, check)
  if (!valid) throw new AuthwardError('INVALID_ID_TOKEN')
}

/**
 * Verifies an ID token: the signature against the provider's published keys, then the
 * issuer, audience, expiry and nonce. Only RS256, ES256 and EdDSA signatures are accepted.
 * @throws AuthwardError INVALID_ID_TOKEN
 */
export async function verifyIdToken(token: string, check: IdTokenCheck): Promise<IdTokenClaims> {
  const jwksUri = check.endpoints.jwks
  if (!jwksUri) throw new AuthwardError('INVALID_ID_TOKEN')
  const claims = (await checkSignature(check.fetch, jwksUri, token)) as unknown as IdTokenClaims
  checkClaims(claims, check)
  return claims
}

/** Empties the signing key cache. For tests. */
export function clearJwksCache(): void {
  jwksCache.clear()
}

/** Reads `email_verified`, which some providers send as the string "true". */
export function claimTrue(value: unknown): boolean {
  return value === true || value === 'true'
}
