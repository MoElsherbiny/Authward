import { afterEach, describe, expect, it, vi } from 'vitest'
import { createResourceGuard, protectedResourceMetadataUrl } from '../src/resource'
import { BASE, jwtAuth, tokenFor as sessionTokenFor } from './fixtures/harness'
import { addClient, basic, codeFor, exchange, params, provider, type Tokens } from './fixtures/oidc'

const API = 'https://mcp.test/mcp'
const ISSUER = `${BASE}/api/auth`
const EXPECTED_SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
}

function expectSecurityHeaders(headers: Headers, cacheControl: string): void {
  expect(headers.get('cache-control')).toBe(cacheControl)
  for (const [name, value] of Object.entries(EXPECTED_SECURITY_HEADERS))
    expect(headers.get(name)).toBe(value)
}

/** Ada's access token for the API, with the JWKS served from the provider. */
async function tokenFor(resource: string | null, scope = 'openid notes:read') {
  const { auth, cookie } = await provider({ resources: [API] })
  const { client, clientSecret } = await addClient(auth)
  const extra = { scope, ...(resource ? { resource } : {}) }
  const code = await codeFor(auth, cookie, await params(client.clientId, extra))
  const response = await exchange(auth, { code }, basic(client.clientId, clientSecret ?? ''))
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    return auth.handler(new Request(`${BASE}${url.pathname}`))
  })
  return ((await response.json()) as Tokens).access_token
}

function guard(scopes?: string[]) {
  return createResourceGuard({
    resource: API,
    issuer: ISSUER,
    jwksUrl: 'https://id.test/api/auth/jwks',
    resourceName: 'Notes MCP',
    ...(scopes ? { scopes } : {}),
  })
}

function request(token?: string): Request {
  return new Request(API, token ? { headers: { authorization: `Bearer ${token}` } } : {})
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('createResourceGuard', () => {
  it('accepts a token issued for this API and returns its scopes', async () => {
    // Arrange
    const token = await tokenFor(API)

    // Act
    const result = await guard().check(request(token), ['notes:read'])

    // Assert
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.scopes).toContain('notes:read')
    if (result.ok) expect(result.claims.sub).toBeTruthy()
  })

  it('refuses a token issued for no API, so tokens cannot be replayed across services', async () => {
    // Arrange
    const token = await tokenFor(null)

    // Act
    const result = await guard().check(request(token))

    // Assert
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(401)
      expect(result.response.headers.get('www-authenticate')).toContain('error="invalid_token"')
    }
  })

  it('answers 401 with the metadata link and no error code when no token was sent', async () => {
    // Act
    const result = await guard().check(request())

    // Assert
    expect(result.ok).toBe(false)
    if (!result.ok) {
      const challenge = result.response.headers.get('www-authenticate') ?? ''
      expect(result.response.status).toBe(401)
      expectSecurityHeaders(result.response.headers, 'no-store')
      expect(challenge).toBe(
        'Bearer resource_metadata="https://mcp.test/.well-known/oauth-protected-resource/mcp"',
      )
    }
  })

  it('answers 403 insufficient_scope when a scope is missing', async () => {
    // Arrange
    const token = await tokenFor(API, 'openid')

    // Act
    const result = await guard().check(request(token), ['notes:read'])

    // Assert
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.response.status).toBe(403)
      expectSecurityHeaders(result.response.headers, 'no-store')
      expect(result.response.headers.get('www-authenticate')).toContain(
        'error="insufficient_scope", scope="notes:read"',
      )
    }
  })

  it.each([
    ['a token that is not a JWT', 'Bearer not-a-token'],
    ['another scheme', 'Basic YTpi'],
    ['a token in two parts', 'Bearer a b'],
  ])('refuses %s', async (_name, header) => {
    // Arrange
    const sent = new Request(API, { headers: { authorization: header } })

    // Act
    const result = await guard().check(sent)

    // Assert
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(401)
  })

  it('refuses a user session JWT even when its audience matches the API', async () => {
    // Arrange
    const { auth } = jwtAuth({ issuer: ISSUER, audience: API })
    const sessionToken = await sessionTokenFor(auth)
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      return auth.handler(new Request(`${BASE}${url.pathname}`))
    })

    // Act
    const result = await guard().check(request(sessionToken))

    // Assert
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.response.status).toBe(401)
  })

  it('serves protected resource metadata (RFC 9728) with security headers', async () => {
    // Act
    const response = guard(['notes:read']).metadataResponse()

    // Assert
    expectSecurityHeaders(response.headers, 'public, max-age=300')
    expect(await response.json()).toEqual({
      resource: API,
      authorization_servers: [ISSUER],
      bearer_methods_supported: ['header'],
      dpop_signing_alg_values_supported: ['ES256', 'EdDSA', 'RS256'],
      scopes_supported: ['notes:read'],
      resource_name: 'Notes MCP',
    })
  })
})

describe('resource guard settings', () => {
  it('builds the well-known URL from the resource path', () => {
    // Act
    const root = protectedResourceMetadataUrl('https://api.test/')
    const nested = protectedResourceMetadataUrl('https://api.test/v1/mcp/')

    // Assert
    expect(root).toBe('https://api.test/.well-known/oauth-protected-resource')
    expect(nested).toBe('https://api.test/.well-known/oauth-protected-resource/v1/mcp')
  })

  it.each([['http://mcp.test/mcp'], ['https://mcp.test/mcp#x'], ['nope']])(
    'refuses the resource %s',
    (resource) => {
      // Act
      const make = () =>
        createResourceGuard({ resource, issuer: ISSUER, jwksUrl: `${ISSUER}/jwks` })

      // Assert
      expect(make).toThrow(TypeError)
    },
  )

  it('takes http for local development when allowed', () => {
    // Act
    const made = createResourceGuard({
      resource: 'http://localhost:3001/mcp',
      issuer: 'http://localhost:3000/api/auth',
      jwksUrl: 'http://localhost:3000/api/auth/jwks',
      allowInsecureUrl: true,
    })

    // Assert
    expect(made.metadataUrl).toBe('http://localhost:3001/.well-known/oauth-protected-resource/mcp')
  })
})
