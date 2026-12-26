import { calculateJwkThumbprint, EmbeddedJWK, jwtVerify } from 'jose'
import { isCanonicalCompactJwt } from './canonical'

/** The algorithms a DPoP proof may be signed with. */
export const DPOP_ALGORITHMS: readonly string[] = ['ES256', 'EdDSA', 'RS256']
/** How far a proof's `iat` may be from now, in seconds. */
export const DPOP_WINDOW = 60
/**
 * How long a used proof `jti` is retained, in seconds. Covers the full `±DPOP_WINDOW` window plus
 * 2 seconds so floored integer `iat` boundaries never leave a sub-second replay window.
 */
export const DPOP_REPLAY_TTL: number = DPOP_WINDOW * 2 + 2
const MAX_LENGTH = 4096
const MAX_PROOFS_TOTAL = 50_000
const MAX_PROOFS_PER_KEY = 1000

/** One request with a DPoP proof (RFC 9449). */
export interface DpopRequest {
  readonly proof: string
  readonly method: string
  /** The URL the client called, as the client sees it. Query and fragment are ignored. */
  readonly url: string
  /** The access token sent along, when there is one. The proof must name its hash. */
  readonly accessToken?: string
  readonly now: Date
}

/** A proof that holds. The caller must still refuse a `jti` it has seen for this key. */
export interface DpopProof {
  /** The thumbprint of the client's key, which goes into `cnf.jkt`. */
  readonly jkt: string
  readonly jti: string
}

/** The SHA-256 hash of a text, base64url. */
async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

function bareUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !URL.canParse(value)) return null
  const url = new URL(value)
  return `${url.origin}${url.pathname}`
}

/** RFC 9449 §4.2: `htu` must not carry a query (`?`) or fragment (`#`). */
function htuUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.includes('?') || value.includes('#')) return null
  return bareUrl(value)
}

/**
 * Checks a DPoP proof: signed by the key inside it, for this method and URL, made just now,
 * and tied to the access token when one is sent (RFC 9449 section 4.3).
 * @returns `null` for any proof that fails
 */
export async function verifyDpopProof(request: DpopRequest): Promise<DpopProof | null> {
  const { proof, now } = request
  if (proof.length > MAX_LENGTH || !isCanonicalCompactJwt(proof)) return null
  try {
    const { payload, protectedHeader } = await jwtVerify(proof, EmbeddedJWK, {
      typ: 'dpop+jwt',
      algorithms: [...DPOP_ALGORITHMS],
      requiredClaims: ['jti', 'htm', 'htu', 'iat'],
      currentDate: now,
    })
    const { jti, iat = 0, htm, htu, ath } = payload
    if (typeof jti !== 'string' || jti.length === 0 || jti.length > 256) return null
    if (Math.abs(Math.floor(now.getTime() / 1000) - iat) > DPOP_WINDOW) return null
    if (htm !== request.method || htuUrl(htu) !== bareUrl(request.url)) return null
    if (request.accessToken !== undefined && ath !== (await sha256(request.accessToken)))
      return null
    if (!protectedHeader.jwk) return null
    return { jkt: await calculateJwkThumbprint(protectedHeader.jwk, 'sha256'), jti }
  } catch {
    return null
  }
}

/**
 * In-memory DPoP replay cache partitioned per key thumbprint (`jkt`), so one noisy key cannot
 * exhaust the global budget and deny service to unrelated clients.
 */
export function createProofMemory(
  maxPerKey: number = MAX_PROOFS_PER_KEY,
  maxTotal: number = MAX_PROOFS_TOTAL,
): (id: string, seconds: number) => Promise<boolean> {
  const buckets = new Map<string, Map<string, number>>()
  let total = 0

  const sweepBucket = (jkt: string, entries: Map<string, number>, now: number): void => {
    for (const [key, until] of entries) {
      if (until > now) break
      entries.delete(key)
      total--
    }
    if (entries.size === 0) buckets.delete(jkt)
  }

  return async (id, seconds) => {
    const now = Date.now()
    const sep = id.indexOf(':')
    const jkt = sep > 0 ? id.slice(0, sep) : id
    const jti = sep > 0 ? id.slice(sep + 1) : id
    const existing = buckets.get(jkt)
    if (existing) sweepBucket(jkt, existing, now)
    if (total >= maxTotal) for (const [k, b] of buckets) sweepBucket(k, b, now)
    const bucket = buckets.get(jkt) ?? new Map<string, number>()
    if (bucket.has(jti) || bucket.size >= maxPerKey || total >= maxTotal) return false
    bucket.set(jti, now + seconds * 1000)
    buckets.set(jkt, bucket)
    total++
    return true
  }
}
