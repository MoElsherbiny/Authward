/**
 * Checks Authward JWTs on any other service, using only the public JWKS. It needs
 * no database, no secret and no Authward server code.
 * @module
 */
import { createRemoteJWKSet, errors, type JWTPayload, type JWTVerifyGetKey, jwtVerify } from 'jose'
import { isCanonicalCompactJwt } from './canonical'

/** The algorithms the `jwt` plugin signs with. */
type Algorithm = 'ES256' | 'EdDSA' | 'RS256'

const ALGORITHMS: readonly Algorithm[] = ['ES256', 'EdDSA', 'RS256']

/** The JWT `typ` header separating user session, OIDC access, and M2M client tokens. */
export type JwtTokenType = 'JWT' | 'at+jwt' | 'client+jwt'

const TOKEN_TYPES: readonly JwtTokenType[] = ['JWT', 'at+jwt', 'client+jwt']

/** Settings for {@link createJwtVerifier}. */
export interface JwtVerifierOptions {
  /** The auth server's JWKS, such as `https://example.com/api/auth/jwks`. Must be HTTPS. */
  readonly jwksUrl: string
  /** The issuer the tokens must name. */
  readonly issuer: string
  /** The audience this service accepts. */
  readonly audience: string | readonly string[]
  /** The algorithms to accept. Default `['ES256']`. */
  readonly algorithms?: readonly Algorithm[]
  /**
   * Expected `typ` header, or several. Default `'JWT'`. Use `'at+jwt'` for OIDC access tokens
   * and `'client+jwt'` for machine clients.
   */
  readonly typ?: JwtTokenType | readonly JwtTokenType[]
  /** Seconds of clock difference to allow. Default 5, at most 60. */
  readonly clockTolerance?: number
  /** Allows an `http:` JWKS URL, for local development only. */
  readonly allowInsecureUrl?: boolean
  /** Called when the JWKS can't be fetched, so an outage of the auth server shows in your logs. */
  readonly onError?: (error: JwksUnavailableError) => void
}

/**
 * The JWKS could not be fetched or read, so nobody knows whether the token is valid. Answer
 * 503, not 401: a client told its token is bad would throw it away.
 */
export class JwksUnavailableError extends Error {
  constructor(cause: unknown) {
    super('The signing keys could not be fetched.', { cause })
    this.name = 'JwksUnavailableError'
  }
}

/** The claims of a token that passed every check. */
export interface VerifiedJwt extends JWTPayload {
  readonly sub: string
  readonly exp: number
}

/**
 * Checks one token. Resolves to `null` for any token that fails. It throws only
 * {@link JwksUnavailableError}, when the keys to check it with can't be fetched.
 */
export type JwtVerifier = (token: string) => Promise<VerifiedJwt | null>

const MAX_TOKEN_LENGTH = 8192

function checkUrl(options: JwtVerifierOptions): URL {
  const url = new URL(options.jwksUrl)
  const local = options.allowInsecureUrl === true && url.protocol === 'http:'
  if (url.protocol !== 'https:' && !local)
    throw new TypeError('jwksUrl must use https, or set allowInsecureUrl for local development.')
  return url
}

/** Tells a key the server doesn't list, which is the token's fault, from an outage. */
function reportOutage(keys: JWTVerifyGetKey): JWTVerifyGetKey {
  return async (header, token) => {
    try {
      return await keys(header, token)
    } catch (error) {
      if (
        error instanceof errors.JWKSNoMatchingKey ||
        error instanceof errors.JWKSMultipleMatchingKeys ||
        error instanceof errors.JOSENotSupported
      )
        throw error
      throw new JwksUnavailableError(error)
    }
  }
}

/**
 * Makes a verifier that fetches and caches the JWKS, refetching when a token names a
 * key it hasn't seen. It checks the signature, algorithm, issuer, audience and expiry.
 * @example
 * const verify = createJwtVerifier({
 *   jwksUrl: 'https://example.com/api/auth/jwks',
 *   issuer: 'https://example.com',
 *   audience: 'https://example.com',
 * })
 * const claims = await verify(token) // null when the token is not valid
 */
export function createJwtVerifier(options: JwtVerifierOptions): JwtVerifier {
  const keys = reportOutage(createRemoteJWKSet(checkUrl(options), { cooldownDuration: 30_000 }))
  const tolerance = options.clockTolerance ?? 5
  if (!Number.isInteger(tolerance) || tolerance < 0 || tolerance > 60)
    throw new TypeError('clockTolerance must be a whole number of seconds from 0 to 60.')
  const types: readonly string[] = [options.typ ?? 'JWT'].flat()
  if (types.length === 0 || types.some((typ) => !TOKEN_TYPES.includes(typ as JwtTokenType)))
    throw new TypeError(`typ must be one of ${TOKEN_TYPES.join(', ')}.`)
  const algorithms = [...(options.algorithms ?? ['ES256'])]
  if (algorithms.length === 0 || algorithms.some((alg) => !ALGORITHMS.includes(alg)))
    throw new TypeError(`algorithms must be one or more of ${ALGORITHMS.join(', ')}.`)
  const audience = typeof options.audience === 'string' ? options.audience : [...options.audience]
  return async (token) => {
    if (token.length > MAX_TOKEN_LENGTH || !isCanonicalCompactJwt(token)) return null
    try {
      const { payload, protectedHeader } = await jwtVerify(token, keys, {
        issuer: options.issuer,
        audience,
        algorithms,
        clockTolerance: tolerance,
        requiredClaims: ['sub', 'exp'],
      })
      if (!types.includes(protectedHeader.typ ?? '')) return null
      return payload as VerifiedJwt
    } catch (error) {
      if (!(error instanceof JwksUnavailableError)) return null
      options.onError?.(error)
      throw error
    }
  }
}
