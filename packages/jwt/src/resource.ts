/**
 * Protects an API or MCP server with tokens from an Authward OpenID Connect provider. It
 * serves OAuth protected resource metadata (RFC 9728) and checks Bearer tokens, answering
 * the way MCP clients expect: 401 with a `resource_metadata` link, or 403 for a missing
 * scope. It needs only the public JWKS: no database, secret or Authward server code.
 * @module
 */
import { createProofMemory, DPOP_ALGORITHMS, DPOP_REPLAY_TTL, verifyDpopProof } from './dpop'
import {
  createJwtVerifier,
  JwksUnavailableError,
  type JwtTokenType,
  type JwtVerifierOptions,
  type VerifiedJwt,
} from './verify'

/** Settings for {@link createResourceGuard}. */
export interface ResourceGuardOptions {
  /** This API's URL, such as `https://mcp.example.com/mcp`. Tokens must name it in `aud`. */
  readonly resource: string
  /** The issuer of the auth server, as its discovery document gives it. */
  readonly issuer: string
  /** The auth server's JWKS, such as `https://example.com/api/auth/jwks`. */
  readonly jwksUrl: string
  /** Scopes this API understands, listed in the metadata. */
  readonly scopes?: readonly string[]
  /** A name for this API, shown by clients that support it. */
  readonly resourceName?: string
  /** Where the metadata is served. Default: `/.well-known/oauth-protected-resource` + path. */
  readonly metadataUrl?: string
  /** The signing algorithms to accept. Default `['ES256']`. */
  readonly algorithms?: JwtVerifierOptions['algorithms']
  /**
   * Expected `typ` header, or several. Default `'at+jwt'`. Add `'client+jwt'` to let machine
   * clients in too; their tokens carry `token_use: 'client'`.
   */
  readonly typ?: JwtTokenType | readonly JwtTokenType[]
  /** Seconds of clock difference to allow when checking `exp` and `nbf`. */
  readonly clockTolerance?: number
  /** Allows `http:` URLs, for local development only. */
  readonly allowInsecureUrl?: boolean
  /** Called when the JWKS can't be fetched. The guard then answers 503, not 401. */
  readonly onError?: JwtVerifierOptions['onError']
  /**
   * Remembers a used DPoP proof for `seconds`, and is true the first time only. Default: this
   * process's memory. Share it between servers so a proof can't be replayed at another one.
   */
  readonly claimProof?: (id: string, seconds: number) => Promise<boolean>
}

/** OAuth 2.0 protected resource metadata (RFC 9728). */
export interface ProtectedResourceMetadata {
  readonly resource: string
  readonly authorization_servers: readonly string[]
  readonly bearer_methods_supported: readonly string[]
  readonly dpop_signing_alg_values_supported?: readonly string[]
  readonly scopes_supported?: readonly string[]
  readonly resource_name?: string
}

/** The result of checking a request. On failure, send `response` as it is. */
export type ResourceCheck =
  | { readonly ok: true; readonly claims: VerifiedJwt; readonly scopes: readonly string[] }
  | { readonly ok: false; readonly response: Response }

/** A guard for one API. */
export interface ResourceGuard {
  readonly metadataUrl: string
  readonly metadata: ProtectedResourceMetadata
  /** The metadata as a response, for `GET metadataUrl`. */
  metadataResponse(): Response
  /** Checks the request's Bearer or DPoP token, and that it holds every scope in `required`. */
  check(request: Request, required?: readonly string[]): Promise<ResourceCheck>
}

const TOKEN = /^(Bearer|DPoP) ([A-Za-z0-9._~+/=-]+)$/i

function checkedUrl(value: string, label: string, insecure: boolean): URL {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new TypeError(`${label} must be a URL.`)
  }
  if (url.protocol !== 'https:' && !(insecure && url.protocol === 'http:'))
    throw new TypeError(`${label} must use https, or set allowInsecureUrl for local development.`)
  if (url.hash || url.username || url.password)
    throw new TypeError(`${label} must have no fragment or user info.`)
  return url
}

/** The default metadata URL: the well-known path, with the resource's path after it. */
export function protectedResourceMetadataUrl(resource: string): string {
  const url = new URL(resource)
  const path = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '')
  return `${url.origin}/.well-known/oauth-protected-resource${path}`
}

function scopesOf(claims: VerifiedJwt): string[] {
  return typeof claims.scope === 'string' ? claims.scope.split(' ').filter(Boolean) : []
}

const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
}

function answer(status: number, error: string, extra: Record<string, string>): Response {
  const headers = {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    ...SECURITY_HEADERS,
    ...extra,
  }
  return new Response(JSON.stringify({ error }), { status, headers })
}

/** The key a token is bound to (`cnf.jkt`), or `null` for a plain Bearer token. */
function boundKey(claims: VerifiedJwt): string | null {
  const jkt = (claims.cnf as { jkt?: unknown } | undefined)?.jkt
  return typeof jkt === 'string' ? jkt : null
}

/**
 * Makes a guard for one API.
 * @example
 * const guard = createResourceGuard({
 *   resource: 'https://mcp.example.com/mcp',
 *   issuer: 'https://example.com/api/auth',
 *   jwksUrl: 'https://example.com/api/auth/jwks',
 *   scopes: ['notes:read'],
 * })
 * const result = await guard.check(request, ['notes:read'])
 * if (!result.ok) return result.response
 */
export function createResourceGuard(options: ResourceGuardOptions): ResourceGuard {
  const insecure = options.allowInsecureUrl === true
  const resource = checkedUrl(options.resource, 'resource', insecure).href
  const metadataUrl = checkedUrl(
    options.metadataUrl ?? protectedResourceMetadataUrl(resource),
    'metadataUrl',
    insecure,
  ).href
  const verify = createJwtVerifier({
    jwksUrl: options.jwksUrl,
    issuer: options.issuer,
    audience: [resource, options.resource],
    typ: options.typ ?? 'at+jwt',
    ...(options.algorithms ? { algorithms: options.algorithms } : {}),
    ...(options.clockTolerance === undefined ? {} : { clockTolerance: options.clockTolerance }),
    ...(insecure ? { allowInsecureUrl: true } : {}),
    ...(options.onError ? { onError: options.onError } : {}),
  })
  const metadata: ProtectedResourceMetadata = {
    resource: options.resource,
    authorization_servers: [options.issuer],
    bearer_methods_supported: ['header'],
    dpop_signing_alg_values_supported: [...DPOP_ALGORITHMS],
    ...(options.scopes ? { scopes_supported: [...options.scopes] } : {}),
    ...(options.resourceName ? { resource_name: options.resourceName } : {}),
  }
  const link = `resource_metadata="${metadataUrl}"`
  const claimProof = options.claimProof ?? createProofMemory()

  /** A bound token needs a fresh proof from its key; a plain one must not claim to have one. */
  async function holds(request: Request, scheme: string, token: string, claims: VerifiedJwt) {
    const jkt = boundKey(claims)
    if (scheme.toLowerCase() === 'bearer') return jkt === null
    const proof = await verifyDpopProof({
      proof: request.headers.get('dpop') ?? '',
      method: request.method,
      // A proxy may change the host, so the public one comes from `resource`.
      url: new URL(new URL(request.url).pathname, resource).href,
      accessToken: token,
      now: new Date(),
    })
    if (!proof || proof.jkt !== jkt) return false
    return claimProof(`${proof.jkt}:${proof.jti}`, DPOP_REPLAY_TTL)
  }

  async function readToken(request: Request, header: string): Promise<VerifiedJwt | null> {
    const [, scheme, token] = TOKEN.exec(header) ?? []
    if (!scheme || !token) return null
    const claims = await verify(token)
    return claims && (await holds(request, scheme, token, claims)) ? claims : null
  }

  return {
    metadataUrl,
    metadata,
    metadataResponse: () =>
      new Response(JSON.stringify(metadata), {
        headers: {
          'content-type': 'application/json',
          'cache-control': 'public, max-age=300',
          // Public data that MCP clients in a browser must be able to read.
          'access-control-allow-origin': '*',
          ...SECURITY_HEADERS,
        },
      }),
    async check(request, required = []) {
      const header = request.headers.get('authorization')
      const wanted = required.length > 0 ? `scope="${required.join(' ')}", ` : ''
      const deny = (status: 401 | 403, code: string | null, error: string): ResourceCheck => {
        const reason = code ? `error="${code}", ` : ''
        const scheme = /^dpop /i.test(header ?? '') ? 'DPoP' : 'Bearer'
        const challenge = `${scheme} ${reason}${wanted}${link}`
        return { ok: false, response: answer(status, error, { 'www-authenticate': challenge }) }
      }
      // RFC 6750: no error code when the request sent no credentials at all.
      if (!header) return deny(401, null, 'invalid_token')
      let claims: VerifiedJwt | null
      try {
        claims = await readToken(request, header)
      } catch (error) {
        if (!(error instanceof JwksUnavailableError)) throw error
        const response = answer(503, 'temporarily_unavailable', { 'retry-after': '30' })
        return { ok: false, response }
      }
      if (!claims) return deny(401, 'invalid_token', 'invalid_token')
      const scopes = scopesOf(claims)
      if (required.some((scope) => !scopes.includes(scope)))
        return deny(403, 'insufficient_scope', 'insufficient_scope')
      return { ok: true, claims, scopes }
    },
  }
}
