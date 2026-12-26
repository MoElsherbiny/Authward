import { base64UrlToBytes, bytesToBase64Url, bytesToUtf8, utf8ToBytes } from '../crypto/encoding'
import { AuthwardError } from '../domain/errors'

/** The parts of a compact JWT. */
export interface DecodedJwt {
  readonly header: Readonly<Record<string, unknown>>
  readonly payload: Readonly<Record<string, unknown>>
  readonly signingInput: Uint8Array<ArrayBuffer>
  readonly signature: Uint8Array<ArrayBuffer>
}

const invalid = (): AuthwardError => new AuthwardError('INVALID_ID_TOKEN')

function strictBytes(part: string | undefined): Uint8Array<ArrayBuffer> | null {
  if (!part) return null
  const bytes = base64UrlToBytes(part)
  return bytes && bytesToBase64Url(bytes) === part ? bytes : null
}

function parsePart(part: string | undefined): Record<string, unknown> {
  const bytes = strictBytes(part)
  if (!bytes) throw invalid()
  try {
    const value: unknown = JSON.parse(bytesToUtf8(bytes))
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid()
    return value as Record<string, unknown>
  } catch {
    throw invalid()
  }
}

/**
 * Splits a compact JWT without checking it.
 * @throws AuthwardError INVALID_ID_TOKEN when it is not a JWT
 */
export function decodeJwt(token: string): DecodedJwt {
  if (token.length > 16_384) throw invalid()
  const [header, payload, signature, extra] = token.split('.')
  if (extra !== undefined || !header || !payload || !signature) throw invalid()
  const signatureBytes = strictBytes(signature)
  if (!signatureBytes) throw invalid()
  return {
    header: parsePart(header),
    payload: parsePart(payload),
    signingInput: utf8ToBytes(`${header}.${payload}`),
    signature: signatureBytes,
  }
}

interface SignatureAlgorithm {
  readonly import: RsaHashedImportParams | EcKeyImportParams | { readonly name: 'Ed25519' }
  readonly verify: AlgorithmIdentifier | EcdsaParams
}

/** The signature algorithms accepted for ID tokens. `none` and HMAC never are. */
const ALGORITHMS: Readonly<Record<string, SignatureAlgorithm>> = {
  RS256: {
    import: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    verify: { name: 'RSASSA-PKCS1-v1_5' },
  },
  ES256: {
    import: { name: 'ECDSA', namedCurve: 'P-256' },
    verify: { name: 'ECDSA', hash: 'SHA-256' },
  },
  EdDSA: { import: { name: 'Ed25519' }, verify: { name: 'Ed25519' } },
}

/** True when `alg` is one Authward accepts. */
export function isSupportedAlgorithm(alg: unknown): alg is string {
  return typeof alg === 'string' && Object.hasOwn(ALGORITHMS, alg)
}

/**
 * Checks a JWT signature with a public JWK.
 * @returns false when the key does not fit or the signature is wrong
 */
export async function verifySignature(jwt: DecodedJwt, jwk: JsonWebKey): Promise<boolean> {
  const alg = jwt.header.alg
  const algorithm = isSupportedAlgorithm(alg) ? ALGORITHMS[alg] : undefined
  if (!algorithm) return false
  try {
    const key = await crypto.subtle.importKey('jwk', jwk, algorithm.import, false, ['verify'])
    return await crypto.subtle.verify(algorithm.verify, key, jwt.signature, jwt.signingInput)
  } catch {
    return false
  }
}
