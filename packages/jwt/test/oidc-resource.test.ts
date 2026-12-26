import { describe, expect, it } from 'vitest'
import { BASE, jwtAuth } from './fixtures/harness'
import {
  addClient,
  authorize,
  basic,
  call,
  codeFor,
  exchange,
  params,
  payloadOf,
  provider,
  type Tokens,
} from './fixtures/oidc'

const API = 'https://mcp.test/mcp'
const ISSUER = `${BASE}/api/auth`

async function apiProvider(resources: string[] = [API]) {
  return provider({ resources })
}

describe('resource indicators (RFC 8707)', () => {
  it('sets the access token audience strictly to the requested API', async () => {
    // Arrange
    const { auth, cookie } = await apiProvider()
    const { client, clientSecret } = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId, { resource: API }))

    // Act
    const response = await exchange(auth, { code }, basic(client.clientId, clientSecret ?? ''))
    const tokens = (await response.json()) as Tokens

    // Assert
    expect(response.status).toBe(200)
    expect(payloadOf(tokens.access_token).aud).toBe(API)
    expect(payloadOf(tokens.id_token ?? '').aud).toBe(client.clientId)
  })

  it('refuses a resource-bound access token on the auth server endpoints and verifyJwt', async () => {
    // Arrange
    const { auth, cookie } = await apiProvider()
    const { client, clientSecret } = await addClient(auth)
    const creds = basic(client.clientId, clientSecret ?? '')
    const code = await codeFor(auth, cookie, await params(client.clientId, { resource: API }))
    const tokens = (await (await exchange(auth, { code }, creds)).json()) as Tokens

    // Act
    const userinfo = await call(auth, '/oidc/userinfo', {
      headers: { authorization: `Bearer ${tokens.access_token}` },
    })
    const verified = await auth.api.verifyJwt({ body: { token: tokens.access_token } })
    const verifiedAt = await auth.api.verifyJwt({
      body: { token: tokens.access_token, typ: 'at+jwt' },
    })

    // Assert
    expect(userinfo.status).toBe(401)
    expect(verified.claims).toBeNull()
    expect(verifiedAt.claims).toBeNull()
  })

  it('sends invalid_target back to the app for an API it does not serve', async () => {
    // Arrange
    const { auth, cookie } = await apiProvider()
    const { client } = await addClient(auth)
    const query = await params(client.clientId, { resource: 'https://evil.test/mcp' })

    // Act
    const { location } = await authorize(auth, query, cookie)

    // Assert
    expect(new URL(location).searchParams.get('error')).toBe('invalid_target')
  })

  it('refuses a code exchange that names another resource than the one approved', async () => {
    // Arrange
    const { auth, cookie } = await apiProvider([API, 'https://other.test/api'])
    const { client, clientSecret } = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId, { resource: API }))

    // Act
    const response = await exchange(
      auth,
      { code, resource: 'https://other.test/api' },
      basic(client.clientId, clientSecret ?? ''),
    )

    // Assert
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'invalid_target' })
  })

  it('keeps the resource on refresh, and refuses a different one', async () => {
    // Arrange
    const { auth, cookie } = await apiProvider([API, 'https://other.test/api'])
    const { client, clientSecret } = await addClient(auth)
    const headers = basic(client.clientId, clientSecret ?? '')
    const code = await codeFor(auth, cookie, await params(client.clientId, { resource: API }))
    const first = (await (await exchange(auth, { code }, headers)).json()) as Tokens
    const form = { grant_type: 'refresh_token', refresh_token: first.refresh_token ?? '' }

    // Act
    const wrong = await call(auth, '/oidc/token', {
      form: { ...form, resource: 'https://other.test/api' },
      headers,
    })
    const right = await call(auth, '/oidc/token', { form, headers })
    const next = (await right.json()) as Tokens

    // Assert
    expect(await wrong.json()).toMatchObject({ error: 'invalid_target' })
    expect(right.status).toBe(200)
    expect(payloadOf(next.access_token).aud).toBe(API)
  })

  it('shows the API on the consent page', async () => {
    // Arrange
    const { auth, cookie } = await apiProvider()
    const { client } = await addClient(auth)
    const query = await params(client.clientId, { resource: API })
    const { location } = await authorize(auth, query, cookie)
    const consentRequest = new URL(location, BASE).searchParams.get('consent_request') ?? ''

    // Act
    const info = await call(auth, `/oidc/consent?consent_request=${consentRequest}`, { cookie })

    // Assert
    expect(await info.json()).toMatchObject({ resource: API })
  })

  it('gives no new tokens for an API taken off the list', async () => {
    // Arrange
    const first = await apiProvider()
    const { client, clientSecret } = await addClient(first.auth)
    const query = await params(client.clientId, { resource: API })
    const code = await codeFor(first.auth, first.cookie, query)
    const headers = basic(client.clientId, clientSecret ?? '')
    const tokens = (await (await exchange(first.auth, { code }, headers)).json()) as Tokens
    const options = { loginPage: '/sign-in', consentPage: '/consent', scopes: ['notes:read'] }
    const { auth } = jwtAuth(
      { issuer: ISSUER, oidcProvider: { ...options, resources: ['https://other.test/api'] } },
      { database: first.database },
    )

    // Act
    const response = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers,
    })

    // Assert
    expect(await response.json()).toMatchObject({ error: 'invalid_target' })
  })
})

describe('resource list checks', () => {
  it.each([
    ['http://api.test/mcp'],
    ['https://api.test/mcp#part'],
    ['https://user@api.test/mcp'],
    ['not a url'],
  ])('refuses %s at startup', async (resource) => {
    // Act
    const start = apiProvider([resource])

    // Assert
    await expect(start).rejects.toThrow()
  })

  it('takes http on localhost for local development', async () => {
    // Act
    const start = apiProvider(['http://localhost:3001/mcp'])

    // Assert
    await expect(start).resolves.toBeDefined()
  })
})
