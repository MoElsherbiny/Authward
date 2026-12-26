import { describe, expect, it } from 'vitest'
import { addClient, call, provider, REDIRECT } from './fixtures/oidc'

describe('oidc provider: dynamic registration', () => {
  const register = (auth: Parameters<typeof call>[0], json: Record<string, unknown>) =>
    call(auth, '/oidc/register', { json })

  it('is off unless turned on', async () => {
    // Arrange
    const { auth } = await provider()

    // Act
    const response = await register(auth, { redirect_uris: [REDIRECT] })

    // Assert
    expect(response.status).toBe(404)
  })

  it('makes a public client with the registration scopes, and announces itself', async () => {
    // Arrange
    const { auth } = await provider({ dynamicRegistration: {} })

    // Act
    const response = await register(auth, {
      client_name: 'Agent',
      redirect_uris: ['http://127.0.0.1/cb'],
    })
    const doc = await (await call(auth, '/.well-known/openid-configuration')).json()

    // Assert
    expect(response.status).toBe(201)
    const body = (await response.json()) as Record<string, unknown>
    expect(body.client_secret).toBeUndefined()
    expect(body.token_endpoint_auth_method).toBe('none')
    expect(body.scope).toBe('openid profile email')
    expect((doc as Record<string, unknown>).registration_endpoint).toBe(
      'http://app.test/api/auth/oidc/register',
    )
  })

  it('gives offline_access only to a client that asks for the refresh_token grant', async () => {
    // Arrange
    const { auth } = await provider({
      dynamicRegistration: { scopes: ['openid', 'offline_access'] },
    })

    // Act
    const without = await register(auth, { redirect_uris: [REDIRECT] })
    const withRefresh = await register(auth, {
      redirect_uris: [REDIRECT],
      grant_types: ['authorization_code', 'refresh_token'],
    })

    // Assert
    expect(((await without.json()) as { scope: string }).scope).toBe('openid')
    expect(((await withRefresh.json()) as { scope: string }).scope).toBe('openid offline_access')
  })

  it.each([
    [
      'a confidential client',
      { token_endpoint_auth_method: 'client_secret_basic' },
      'invalid_client_metadata',
    ],
    ['the implicit flow', { response_types: ['token'] }, 'invalid_client_metadata'],
    ['a scope outside the list', { scope: 'openid notes:read' }, 'invalid_client_metadata'],
    ['a native redirect', { redirect_uris: ['com.evil.app:/cb'] }, 'invalid_redirect_uri'],
  ])('refuses %s', async (_, extra, error) => {
    // Arrange
    const { auth } = await provider({ dynamicRegistration: {} })

    // Act
    const response = await register(auth, { redirect_uris: [REDIRECT], ...extra })

    // Assert
    expect(response.status).toBe(400)
    expect(((await response.json()) as { error: string }).error).toBe(error)
  })
})

describe('oidc provider: options', () => {
  it.each([
    ['a login page off-site over http', { loginPage: 'http://evil.test/login' }],
    ['a custom scope with a space', { scopes: ['notes read'] }],
    ['an access token longer than the JWT', { accessTokenExpiresIn: 10_000_000 }],
    ['a zero client limit', { maximumClients: 0 }],
    ['a registration scope that does not exist', { dynamicRegistration: { scopes: ['admin'] } }],
  ])('refuses %s at startup', async (_, options) => {
    // Act
    const build = provider(options)

    // Assert
    await expect(build).rejects.toThrow(/oidcProvider/)
  })
})

describe('oidc provider: client limits', () => {
  it('keeps self-registered apps from using up the limit for your own clients', async () => {
    // Arrange
    const { auth } = await provider({ maximumClients: 1, dynamicRegistration: {} })
    const first = await call(auth, '/oidc/register', { json: { redirect_uris: [REDIRECT] } })

    // Act
    const second = await call(auth, '/oidc/register', { json: { redirect_uris: [REDIRECT] } })
    const own = await addClient(auth)

    // Assert
    expect(first.status).toBe(201)
    // The first was never used, so it made room.
    expect(second.status).toBe(201)
    expect(own.client.clientId).toMatch(/^agoc_/)
  })
})
