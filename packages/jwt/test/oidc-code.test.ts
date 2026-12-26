import { decodeProtectedHeader } from 'jose'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  addClient,
  basic,
  call,
  codeFor,
  exchange,
  later,
  params,
  payloadOf,
  provider,
  signedInTokens,
  type Tokens,
} from './fixtures/oidc'

const ISSUER = 'http://app.test/api/auth'

afterEach(() => {
  vi.useRealTimers()
})

describe('oidc provider: code exchange', () => {
  it('gives an access token, an ID token and a refresh token that never get cached', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId))

    // Act
    const response = await exchange(auth, { code }, basic(client.clientId, clientSecret ?? ''))
    const tokens = (await response.json()) as Tokens

    // Assert
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(tokens.token_type).toBe('Bearer')
    expect(tokens.scope).toBe('openid profile email offline_access')
    expect(tokens.refresh_token).toMatch(/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{43}$/)
    const id = payloadOf(tokens.id_token ?? '')
    expect(id).toMatchObject({
      iss: ISSUER,
      aud: client.clientId,
      azp: client.clientId,
      nonce: 'n-456',
    })
    expect(id.email).toBe('ada@example.com')
    expect(typeof id.at_hash).toBe('string')
    const access = payloadOf(tokens.access_token)
    expect(decodeProtectedHeader(tokens.access_token).typ).toBe('at+jwt')
    expect(decodeProtectedHeader(tokens.id_token ?? '').typ).toBe('JWT')
    expect(access).toMatchObject({ client_id: client.clientId, token_use: 'oidc' })
    expect(access.sub).toBe(id.sub)
    const asSession = await auth.api.verifyJwt({ body: { token: tokens.access_token } })
    expect(asSession.claims).toBeNull()
  })

  it('leaves out the ID token without openid and the refresh token without offline_access', async () => {
    // Arrange
    const { auth, cookie } = await provider()

    // Act
    const { tokens } = await signedInTokens(auth, cookie, { scope: 'notes:read' })

    // Assert
    expect(tokens.id_token).toBeUndefined()
    expect(tokens.refresh_token).toBeUndefined()
    expect(tokens.scope).toBe('notes:read')
  })

  it('takes the secret in the form body as well as in Basic', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId))

    // Act
    const response = await exchange(auth, {
      code,
      client_id: client.clientId,
      client_secret: clientSecret ?? '',
    })

    // Assert
    expect(response.status).toBe(200)
  })

  it.each([
    ['a wrong secret', (id: string) => basic(id, 'agos_wrong')],
    ['no secret from a confidential client', (id: string) => ({ 'x-client': id })],
  ])('refuses %s with 401 and a Basic challenge', async (_, headers) => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId))
    const form = headers(client.clientId)['x-client']
      ? { code, client_id: client.clientId }
      : { code }

    // Act
    const response = await exchange(auth, form, headers(client.clientId))

    // Assert
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toContain('Basic')
    expect(((await response.json()) as { error: string }).error).toBe('invalid_client')
  })

  it('refuses two ways of sending the client at once', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId))

    // Act
    const response = await exchange(
      auth,
      { code, client_id: client.clientId, client_secret: clientSecret ?? '' },
      basic(client.clientId, clientSecret ?? ''),
    )

    // Assert
    expect(response.status).toBe(401)
  })

  it('lets a public client in with PKCE alone, and refuses a secret from it', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth, 'public')
    const first = await codeFor(auth, cookie, await params(client.clientId))
    const second = await codeFor(auth, cookie, await params(client.clientId))

    // Act
    const ok = await exchange(auth, { code: first, client_id: client.clientId })
    const withSecret = await exchange(
      auth,
      second ? { code: second } : {},
      basic(client.clientId, 'agos_x'),
    )

    // Assert
    expect(ok.status).toBe(200)
    expect(withSecret.status).toBe(401)
  })

  it.each([
    ['a wrong PKCE verifier', { code_verifier: 'w'.repeat(43) }],
    ['a short PKCE verifier', { code_verifier: 'short' }],
    ['another redirect URI', { redirect_uri: 'https://client.test/other' }],
  ])('refuses %s as invalid_grant', async (_, form) => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId))

    // Act
    const response = await exchange(
      auth,
      { code, ...form },
      basic(client.clientId, clientSecret ?? ''),
    )

    // Assert
    expect(response.status).toBe(400)
    expect(((await response.json()) as { error: string }).error).toBe('invalid_grant')
  })

  it('refuses a code sent by another client', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth)
    const other = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId))

    // Act
    const response = await exchange(
      auth,
      { code },
      basic(other.client.clientId, other.clientSecret ?? ''),
    )

    // Assert
    expect(((await response.json()) as { error: string }).error).toBe('invalid_grant')
  })

  it('refuses a code whose redirect URI was taken off the client', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId))
    await auth.api.updateOidcClient({
      body: { clientId: client.clientId, redirectURIs: ['https://client.test/new'] },
    })

    // Act
    const response = await exchange(auth, { code }, basic(client.clientId, clientSecret ?? ''))

    // Assert
    expect(((await response.json()) as { error: string }).error).toBe('invalid_grant')
  })

  it('refuses a code after 60 seconds', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId))
    later(61)

    // Act
    const response = await exchange(auth, { code }, basic(client.clientId, clientSecret ?? ''))

    // Assert
    expect(((await response.json()) as { error: string }).error).toBe('invalid_grant')
  })

  it('refuses a used code and cuts off the tokens it gave', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth)
    const code = await codeFor(auth, cookie, await params(client.clientId))
    const creds = basic(client.clientId, clientSecret ?? '')
    const first = (await (await exchange(auth, { code }, creds)).json()) as Tokens

    // Act
    const replay = await exchange(auth, { code }, creds)
    const refresh = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: first.refresh_token ?? '' },
      headers: creds,
    })

    // Assert
    expect(replay.status).toBe(400)
    expect(refresh.status).toBe(400)
  })
})
