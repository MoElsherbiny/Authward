import { describe, expect, it } from 'vitest'
import { addClient, authorize, call, params, provider, REDIRECT } from './fixtures/oidc'

const BASE = 'http://app.test'

describe('oidc provider: discovery', () => {
  it('publishes the endpoints, S256 only and the issuer the tokens use', async () => {
    // Arrange
    const { auth } = await provider()

    // Act
    const response = await call(auth, '/.well-known/openid-configuration')
    const doc = (await response.json()) as Record<string, unknown>

    // Assert
    expect(doc.issuer).toBe(`${BASE}/api/auth`)
    expect(doc.authorization_endpoint).toBe(`${BASE}/api/auth/oidc/authorize`)
    expect(doc.jwks_uri).toBe(`${BASE}/api/auth/jwks`)
    expect(doc.code_challenge_methods_supported).toEqual(['S256'])
    expect(doc.scopes_supported).toContain('notes:read')
    expect(doc.registration_endpoint).toBeUndefined()
    const oauth = await (await call(auth, '/.well-known/oauth-authorization-server')).json()
    expect(oauth).toEqual(doc)
  })
})

describe('oidc provider: authorize', () => {
  it.each([
    ['an unknown client', { client_id: 'agoc_nobody' }, 'invalid_client'],
    [
      'an unregistered redirect URI',
      { redirect_uri: 'https://evil.test/cb' },
      'invalid_redirect_uri',
    ],
    ['a look-alike redirect URI', { redirect_uri: `${REDIRECT}/../steal` }, 'invalid_redirect_uri'],
  ])('shows an error and never redirects for %s', async (_, extra, error) => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)

    // Act
    const { response, location } = await authorize(
      auth,
      await params(client.clientId, extra),
      cookie,
    )

    // Assert
    expect(response.status).toBe(400)
    expect(location).toBe('')
    expect(((await response.json()) as { error: string }).error).toBe(error)
  })

  it('refuses a repeated parameter without redirecting', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)
    const query = new URLSearchParams(await params(client.clientId))
    query.append('client_id', client.clientId)

    // Act
    const response = await call(auth, `/oidc/authorize?${query}`, { cookie })

    // Assert
    expect(response.status).toBe(400)
  })

  it.each([
    ['no PKCE challenge', { code_challenge: '' }, 'invalid_request'],
    ['the plain PKCE method', { code_challenge_method: 'plain' }, 'invalid_request'],
    ['the implicit flow', { response_type: 'token' }, 'unsupported_response_type'],
    ['a scope the client may not use', { scope: 'openid admin' }, 'invalid_scope'],
    ['no scope', { scope: '' }, 'invalid_scope'],
    ['a request object', { request: 'eyJ.x.y' }, 'request_not_supported'],
    ['an unknown prompt', { prompt: 'create' }, 'invalid_request'],
    ['prompt=none with another', { prompt: 'none login' }, 'invalid_request'],
  ])('sends %s back to the client as an error with state and iss', async (_, extra, error) => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)

    // Act
    const { location } = await authorize(auth, await params(client.clientId, extra), cookie)

    // Assert
    const url = new URL(location)
    expect(`${url.origin}${url.pathname}`).toBe(REDIRECT)
    expect(url.searchParams.get('error')).toBe(error)
    expect(url.searchParams.get('state')).toBe('st-123')
    expect(url.searchParams.get('iss')).toBe(`${BASE}/api/auth`)
  })

  it('sends a signed-out user to the login page with a link back', async () => {
    // Arrange
    const { auth } = await provider()
    const { client } = await addClient(auth)

    // Act
    const { location } = await authorize(auth, await params(client.clientId, { prompt: 'login' }))

    // Assert
    const url = new URL(location, BASE)
    expect(url.pathname).toBe('/sign-in')
    const back = new URL(url.searchParams.get('callbackURL') ?? '')
    expect(back.pathname).toBe('/api/auth/oidc/authorize')
    expect(back.searchParams.get('client_id')).toBe(client.clientId)
    // It stays in the link, so the check on the way back can't be skipped.
    expect(back.searchParams.get('prompt')).toBe('login')
  })

  it.each([
    ['login_required', undefined],
    ['consent_required', 'cookie'],
  ])('answers prompt=none with %s instead of showing a page', async (error, who) => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)

    // Act
    const query = await params(client.clientId, { prompt: 'none' })
    const { location } = await authorize(auth, query, who ? cookie : undefined)

    // Assert
    expect(new URL(location).searchParams.get('error')).toBe(error)
  })

  it('lets a loopback redirect use any port, but not another path', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const loopback = 'http://127.0.0.1/cb'
    const { client } = await addClient(auth, 'public', {
      redirectURIs: [loopback],
    })

    // Act
    const port = await authorize(
      auth,
      await params(client.clientId, { redirect_uri: 'http://127.0.0.1:53111/cb' }),
      cookie,
    )
    const path = await authorize(
      auth,
      await params(client.clientId, { redirect_uri: 'http://127.0.0.1:53111/other' }),
      cookie,
    )

    // Assert
    expect(port.location).toMatch(/^\/consent/)
    expect(path.response.status).toBe(400)
  })

  it('refuses a disabled client as unknown', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)
    await auth.api.updateOidcClient({ body: { clientId: client.clientId, disabled: true } })

    // Act
    const { response } = await authorize(auth, await params(client.clientId), cookie)

    // Assert
    expect(response.status).toBe(400)
  })
})
