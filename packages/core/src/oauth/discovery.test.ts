import { describe, expect, it } from 'vitest'
import { discoverEndpoints } from './discovery'

const serve =
  (doc: Record<string, unknown>, status = 200) =>
  async (input: string | URL | Request) => {
    seen.push(String(input))
    return new Response(JSON.stringify(doc), { status })
  }
const seen: string[] = []

const doc = (issuer: string) => ({
  issuer,
  authorization_endpoint: `${issuer}/authorize`,
  token_endpoint: `${issuer}/token`,
  userinfo_endpoint: `${issuer}/userinfo`,
  jwks_uri: `${issuer}/jwks`,
})

describe('discoverEndpoints', () => {
  it('reads the endpoints from the well-known document', async () => {
    // Arrange
    const fetcher = serve(doc('https://id.example'))

    // Act
    const endpoints = await discoverEndpoints(fetcher, 'https://id.example/')

    // Assert
    expect(seen.at(-1)).toBe('https://id.example/.well-known/openid-configuration')
    expect(endpoints).toEqual({
      authorization: 'https://id.example/authorize',
      token: 'https://id.example/token',
      userInfo: 'https://id.example/userinfo',
      jwks: 'https://id.example/jwks',
      issuer: 'https://id.example',
    })
  })

  it('keeps the ways the token endpoint takes the client secret', async () => {
    // Arrange
    const methods = ['client_secret_basic', 7]
    const fetcher = serve({
      ...doc('https://id.example'),
      token_endpoint_auth_methods_supported: methods,
    })

    // Act
    const endpoints = await discoverEndpoints(fetcher, 'https://id.example')

    // Assert
    expect(endpoints.tokenAuthMethods).toEqual(['client_secret_basic'])
  })

  it('takes a full discovery URL and allows http on localhost', async () => {
    // Arrange
    const issuer = 'http://localhost:9000/realms/dev'
    const fetcher = serve({ ...doc(issuer), userinfo_endpoint: undefined })

    // Act
    const endpoints = await discoverEndpoints(fetcher, `${issuer}/.well-known/openid-configuration`)

    // Assert
    expect(endpoints.issuer).toBe(issuer)
    expect(endpoints.userInfo).toBeUndefined()
  })

  it.each([
    ['an issuer that does not match', 'https://id.example', doc('https://evil.example'), 'issuer'],
    ['an http issuer URL', 'http://id.example', doc('http://id.example'), 'https'],
    [
      'a missing token endpoint',
      'https://id.example',
      { ...doc('https://id.example'), token_endpoint: undefined },
      'token_endpoint',
    ],
    [
      'an endpoint that is not a URL',
      'https://id.example',
      { ...doc('https://id.example'), jwks_uri: 'not a url' },
      'jwks_uri',
    ],
    ['a discovery URL that is not a URL', 'nope', doc('https://id.example'), 'discoveryUrl'],
  ])('rejects %s', async (_label, url, body, hint) => {
    // Arrange
    const fetcher = serve(body)

    // Act
    const result = discoverEndpoints(fetcher, url)

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'PROVIDER_ERROR' })
    await expect(result).rejects.toThrow(hint)
  })

  it('reports a provider that answers with an error', async () => {
    // Arrange
    const fetcher = serve({ error: 'down' }, 503)

    // Act
    const result = discoverEndpoints(fetcher, 'https://id.example')

    // Assert
    await expect(result).rejects.toMatchObject({ code: 'PROVIDER_ERROR' })
  })
})
