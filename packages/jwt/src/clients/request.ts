/** A client credentials request after parsing, or the RFC 6749 error to answer with. */
export type ParsedTokenRequest =
  | {
      readonly ok: true
      readonly clientId: string
      readonly clientSecret: string
      readonly scope: string | undefined
      /** The API the token is for, or `undefined` for the default audience. */
      readonly resource: string | undefined
    }
  | { readonly ok: false; readonly error: TokenError }

/** The RFC 6749 section 5.2 errors this route can give. */
export type TokenError =
  | 'invalid_request'
  | 'invalid_client'
  | 'unsupported_grant_type'
  | 'invalid_scope'
  | 'invalid_target'
  | 'invalid_dpop_proof'

const MAX_FIELD = 255
const MAX_SCOPE = 2048

function field(
  body: Record<string, unknown>,
  name: string,
  max: number,
): string | undefined | null {
  const value = body[name]
  if (value === undefined) return undefined
  // A repeated parameter arrives as an array, which RFC 6749 section 3.2 forbids.
  if (typeof value !== 'string' || value.length === 0 || value.length > max) return null
  return value
}

/** The client id and secret from an HTTP Basic header, or `null` when it is malformed. */
export function basicCredentials(header: string): { id: string; secret: string } | null {
  const match = /^Basic ([A-Za-z0-9+/=]{1,1024})$/.exec(header.trim())
  if (!match?.[1]) return null
  try {
    const decoded = atob(match[1])
    const colon = decoded.indexOf(':')
    if (colon < 1) return null
    const id = decodeURIComponent(decoded.slice(0, colon))
    const secret = decodeURIComponent(decoded.slice(colon + 1))
    if (!id || !secret || id.length > MAX_FIELD || secret.length > MAX_FIELD) return null
    return { id, secret }
  } catch {
    return null
  }
}

type Credentials = { readonly id: string; readonly secret: string } | TokenError

/** The one way the client authenticated: HTTP Basic or the body, never both. */
function clientAuth(
  authorization: string | null,
  bodyId: string | undefined,
  bodySecret: string | undefined,
): Credentials {
  if (authorization === null) {
    if (bodyId === undefined || bodySecret === undefined) return 'invalid_client'
    return { id: bodyId, secret: bodySecret }
  }
  // RFC 6749 section 2.3: a client must not use more than one way to authenticate.
  if (bodySecret !== undefined) return 'invalid_request'
  const credentials = basicCredentials(authorization)
  if (!credentials || (bodyId !== undefined && bodyId !== credentials.id)) return 'invalid_client'
  return credentials
}

/** Reads a token request: the grant type, the scope and one way of client authentication. */
export function parseTokenRequest(body: unknown, authorization: string | null): ParsedTokenRequest {
  const fail = (error: TokenError): ParsedTokenRequest => ({ ok: false, error })
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    return fail('invalid_request')
  const record = body as Record<string, unknown>
  const grant = field(record, 'grant_type', 64)
  const scope = field(record, 'scope', MAX_SCOPE)
  const resource = field(record, 'resource', MAX_SCOPE)
  const bodyId = field(record, 'client_id', MAX_FIELD)
  const bodySecret = field(record, 'client_secret', MAX_FIELD)
  if (!grant || scope === null || resource === null || bodyId === null || bodySecret === null)
    return fail('invalid_request')
  if (grant !== 'client_credentials') return fail('unsupported_grant_type')
  const credentials = clientAuth(authorization, bodyId, bodySecret)
  if (typeof credentials === 'string') return fail(credentials)
  return { ok: true, clientId: credentials.id, clientSecret: credentials.secret, scope, resource }
}

/** The scopes granted for a request, or `null` when it asks for one the client lacks. */
export function grantedScopes(
  requested: string | undefined,
  held: readonly string[],
): string[] | null {
  if (requested === undefined) return [...held]
  const asked = [...new Set(requested.split(' ').filter((s) => s.length > 0))]
  if (asked.length === 0 || requested.trim() !== requested || requested.includes('  ')) return null
  return asked.every((s) => held.includes(s)) ? asked : null
}
