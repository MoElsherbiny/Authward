import { decodeProtectedHeader } from 'jose'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createJwtVerifier } from '../src/verify'
import { basic, clientAuth, tokenRequest } from './fixtures/clients'
import { BASE } from './fixtures/harness'

const GRANT = { grant_type: 'client_credentials' }

async function withClient(scopes: string[] = ['read', 'write']) {
  const setup = clientAuth()
  const created = await setup.auth.api.createOAuthClient({
    body: { name: 'Billing worker', scopes },
  })
  return { ...setup, id: created.client.clientId, secret: created.clientSecret }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('POST /oauth2/token', () => {
  it('gives a token that another service checks with only the public JWKS', async () => {
    // Arrange
    const { auth, id, secret } = await withClient()
    const response = await tokenRequest(auth, GRANT, basic(id, secret))
    const { access_token } = (await response.json()) as { access_token: string }
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input))
      return auth.handler(new Request(`${BASE}${url.pathname}`))
    })
    const verifyClient = createJwtVerifier({
      jwksUrl: 'https://id.test/api/auth/jwks',
      issuer: BASE,
      audience: BASE,
      typ: 'client+jwt',
    })
    const verifyUser = createJwtVerifier({
      jwksUrl: 'https://id.test/api/auth/jwks',
      issuer: BASE,
      audience: BASE,
    })

    // Act
    const claims = await verifyClient(access_token)
    const asUser = await verifyUser(access_token)

    // Assert
    expect(decodeProtectedHeader(access_token).typ).toBe('client+jwt')
    expect(claims).toMatchObject({ client_id: id, token_use: 'client' })
    expect(asUser).toBeNull()
  })

  it('gives a short-lived JWT for a client that signs in with HTTP Basic', async () => {
    // Arrange
    const { auth, id, secret } = await withClient()

    // Act
    const response = await tokenRequest(auth, GRANT, basic(id, secret))
    const body = (await response.json()) as Record<string, unknown>
    const token = String(body.access_token)
    const { claims } = await auth.api.verifyJwt({ body: { token, typ: 'client+jwt' } })
    const asSession = await auth.api.verifyJwt({ body: { token } })
    const asOidc = await auth.api.verifyJwt({ body: { token, typ: 'at+jwt' } })

    // Assert
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(body).toMatchObject({ token_type: 'Bearer', expires_in: 300, scope: 'read write' })
    expect(claims).toMatchObject({
      sub: id,
      client_id: id,
      scope: 'read write',
      token_use: 'client',
    })
    expect(claims).not.toHaveProperty('email')
    expect(asSession.claims).toBeNull()
    expect(asOidc.claims).toBeNull()
  })

  it('isolates M2M client tokens from user session JWTs', async () => {
    // Arrange
    const { auth } = await withClient()
    const { token: userToken } = await auth.api.signJwt({ body: { subject: 'user-1' } })

    // Act
    const asClient = await auth.api.verifyJwt({ body: { token: userToken, typ: 'client+jwt' } })

    // Assert
    expect(asClient.claims).toBeNull()
  })

  it('accepts the id and secret in the form body and narrows the scope', async () => {
    // Arrange
    const { auth, id, secret } = await withClient()

    // Act
    const response = await tokenRequest(auth, {
      ...GRANT,
      client_id: id,
      client_secret: secret,
      scope: 'read',
    })

    // Assert
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ scope: 'read' })
  })

  it('gives the same invalid_client answer for a wrong secret and an unknown client', async () => {
    // Arrange
    const { auth, id, secret } = await withClient()

    // Act
    const wrong = await tokenRequest(auth, GRANT, basic(id, `${secret}x`))
    const unknown = await tokenRequest(auth, GRANT, basic('agc_nobody', secret))

    // Assert
    expect(wrong.status).toBe(401)
    expect(wrong.headers.get('www-authenticate')).toContain('Basic')
    expect(await wrong.json()).toEqual(await unknown.json())
    expect(unknown.status).toBe(401)
  })

  it('refuses a scope the client does not hold', async () => {
    // Arrange
    const { auth, id, secret } = await withClient(['read'])

    // Act
    const response = await tokenRequest(auth, { ...GRANT, scope: 'read write' }, basic(id, secret))

    // Assert
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'invalid_scope' })
  })

  it('refuses two ways of signing in, other grants and malformed requests', async () => {
    // Arrange
    const { auth, id, secret } = await withClient()
    const both = { ...GRANT, client_id: id, client_secret: secret }
    const json = { 'content-type': 'application/json' }

    // Act
    const answers = await Promise.all([
      tokenRequest(auth, both, basic(id, secret)),
      tokenRequest(auth, { grant_type: 'password' }, basic(id, secret)),
      tokenRequest(auth, {}, basic(id, secret)),
      tokenRequest(auth, GRANT, { authorization: 'Basic !!!' }),
      tokenRequest(auth, GRANT),
      tokenRequest(auth, { ...GRANT, scope: ' read' }, basic(id, secret)),
      auth.handler(
        new Request('http://app.test/api/auth/oauth2/token', {
          method: 'POST',
          headers: json,
          body: JSON.stringify(both),
        }),
      ),
    ])
    const errors = await Promise.all(
      answers.map(async (r) => ((await r.json()) as { error: string }).error),
    )

    // Assert
    expect(errors).toEqual([
      'invalid_request',
      'unsupported_grant_type',
      'invalid_request',
      'invalid_client',
      'invalid_client',
      'invalid_scope',
      'invalid_request',
    ])
  })

  it('refuses a repeated parameter', async () => {
    // Arrange
    const { auth, id, secret } = await withClient()
    const request = new Request('http://app.test/api/auth/oauth2/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...basic(id, secret) },
      body: 'grant_type=client_credentials&scope=read&scope=write',
    })

    // Act
    const response = await auth.handler(request)

    // Assert
    expect(await response.json()).toMatchObject({ error: 'invalid_request' })
  })
})
