import { type AuthContext, bytesToBase64Url, randomBytes } from '@authward/core'
import { createLocalJWKSet, jwtVerify, SignJWT } from 'jose'
import { isCanonicalCompactJwt } from './canonical'
import { publicKeys, signingKey } from './keys'
import { audienceOf, issuerOf } from './settings'
import type { JwtClaims, JwtTokenType, ResolvedJwt } from './types'

/** Claims Authward always sets itself. Anything passed under these names is dropped. */
const RESERVED = new Set(['iss', 'sub', 'aud', 'iat', 'exp', 'nbf', 'jti'])
// Far longer than any token Authward signs; stops huge inputs before any parsing.
const MAX_TOKEN_LENGTH = 8192

function ownClaims(claims: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [name, value] of Object.entries(claims)) if (!RESERVED.has(name)) out[name] = value
  return out
}

/** What to put in a new token. */
export interface TokenRequest {
  readonly subject: string
  readonly claims?: Readonly<Record<string, unknown>>
  /** Seconds. Default and maximum: the plugin's `expiresIn`. */
  readonly expiresIn?: number
  /** An API the token is for (RFC 8707). Replaces the default audience when set. */
  readonly resource?: string | null
  /** Token type header (`typ`). Default `'JWT'`. */
  readonly typ?: JwtTokenType
}

/** Options for {@link verifyToken}. */
export interface VerifyTokenOptions {
  /** Expected `typ` header. Default `'JWT'`. */
  readonly typ?: JwtTokenType
  /** Expected audience. Default the plugin's configured audience (or issuer). */
  readonly audience?: string | readonly string[]
}

function audienceFor(
  settings: ResolvedJwt,
  issuer: string,
  typ: JwtTokenType,
  resource?: string | null,
): string | string[] {
  if (resource) return resource
  // OIDC and M2M tokens without an RFC 8707 resource target the issuer only, never `jwt.audience`.
  if (typ === 'at+jwt' || typ === 'client+jwt') return issuer
  return audienceOf(settings, issuer)
}

/** Signs a token with the current key: `iss`, `aud`, `sub`, `iat`, `exp` and a random `jti`. */
export async function signToken(
  context: AuthContext,
  settings: ResolvedJwt,
  request: TokenRequest,
): Promise<string> {
  const issuer = issuerOf(settings, context)
  const key = await signingKey(context, settings)
  const now = Math.floor(context.now().getTime() / 1000)
  const lifetime = Math.min(request.expiresIn ?? settings.expiresIn, settings.expiresIn)
  const typ = request.typ ?? 'JWT'
  return new SignJWT(ownClaims(request.claims ?? {}))
    .setProtectedHeader({ alg: key.alg, kid: key.kid, typ })
    .setIssuer(issuer)
    .setAudience(audienceFor(settings, issuer, typ, request.resource))
    .setSubject(request.subject)
    .setIssuedAt(now)
    .setExpirationTime(now + lifetime)
    .setJti(bytesToBase64Url(randomBytes(16)))
    .sign(key.key)
}

/**
 * Checks a token against this app's own keys: signature, algorithm, typ, issuer, audience
 * and expiry. Any failure gives `null`, never a reason, so callers can't probe.
 */
export async function verifyToken(
  context: AuthContext,
  settings: ResolvedJwt,
  token: string,
  options?: VerifyTokenOptions,
): Promise<JwtClaims | null> {
  if (token.length > MAX_TOKEN_LENGTH || !isCanonicalCompactJwt(token)) return null
  const keys = await publicKeys(context, settings)
  if (keys.length === 0) return null
  const issuer = issuerOf(settings, context)
  const typ = options?.typ ?? 'JWT'
  const audience =
    options?.audience === undefined
      ? audienceFor(settings, issuer, typ)
      : typeof options.audience === 'string'
        ? options.audience
        : [...options.audience]
  try {
    const { payload, protectedHeader } = await jwtVerify(
      token,
      createLocalJWKSet({ keys: [...keys] }),
      {
        issuer,
        audience,
        algorithms: [...new Set(keys.map((key) => key.alg))],
        requiredClaims: ['sub', 'iat', 'exp', 'jti'],
        currentDate: context.now(),
        typ,
      },
    )
    if (protectedHeader.typ !== typ) return null
    return payload as JwtClaims
  } catch {
    return null
  }
}
