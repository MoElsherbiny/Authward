import { describe, expect, it } from 'vitest'
import { addClient, basic, call, codeFor, params, provider, signedInTokens } from './fixtures/oidc'

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

describe('oidc provider: userinfo', () => {
  it('answers with the claims the scopes allow, by GET and by POST', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { tokens } = await signedInTokens(auth, cookie, { scope: 'openid email' })

    // Act
    const get = await call(auth, '/oidc/userinfo', { headers: bearer(tokens.access_token) })
    const post = await call(auth, '/oidc/userinfo', {
      method: 'POST',
      form: {},
      headers: bearer(tokens.access_token),
    })

    // Assert
    const body = (await get.json()) as Record<string, unknown>
    expect(body.email).toBe('ada@example.com')
    expect(body.name).toBeUndefined()
    expect(post.status).toBe(200)
  })

  it.each([
    ['no token', {}],
    ['a forged token', bearer('eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.')],
  ])('answers %s with 401 and a Bearer challenge', async (_, headers) => {
    // Arrange
    const { auth } = await provider()

    // Act
    const response = await call(auth, '/oidc/userinfo', { headers })

    // Assert
    expect(response.status).toBe(401)
    expect(response.headers.get('www-authenticate')).toContain('Bearer error="invalid_token"')
  })

  it('refuses a token without openid, an ordinary session JWT, and a crafted JWT with token_use oidc', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, tokens } = await signedInTokens(auth, cookie, { scope: 'notes:read' })
    const session = await call(auth, '/token', { cookie })
    const { token } = (await session.json()) as { token: string }
    const crafted = await auth.api.signJwt({
      body: {
        subject: 'user-1',
        claims: { token_use: 'oidc', client_id: client.clientId, scope: 'openid' },
      },
    })

    // Act
    const noOpenid = await call(auth, '/oidc/userinfo', { headers: bearer(tokens.access_token) })
    const plain = await call(auth, '/oidc/userinfo', { headers: bearer(token) })
    const forgedUse = await call(auth, '/oidc/userinfo', { headers: bearer(crafted.token) })

    // Assert
    expect(noOpenid.status).toBe(401)
    expect(plain.status).toBe(401)
    expect(forgedUse.status).toBe(401)
  })
})

describe('oidc provider: revoke and introspect', () => {
  it('revokes a refresh token family for its own client, and always answers 200', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const creds = basic(client.clientId, secret)

    // Act
    const unknown = await call(auth, '/oidc/revoke', { form: { token: 'nope' }, headers: creds })
    const revoke = await call(auth, '/oidc/revoke', {
      form: { token: tokens.refresh_token ?? '' },
      headers: creds,
    })
    const refresh = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers: creds,
    })

    // Assert
    expect(unknown.status).toBe(200)
    expect(revoke.status).toBe(200)
    expect(refresh.status).toBe(400)
  })

  it('never lets one client revoke or read another client’s tokens', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const other = await addClient(auth)
    const otherCreds = basic(other.client.clientId, other.clientSecret ?? '')

    // Act
    await call(auth, '/oidc/revoke', {
      form: { token: tokens.refresh_token ?? '' },
      headers: otherCreds,
    })
    const peek = await call(auth, '/oidc/introspect', {
      form: { token: tokens.access_token },
      headers: otherCreds,
    })
    const refresh = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers: basic(client.clientId, secret),
    })

    // Assert
    expect(await peek.json()).toEqual({ active: false })
    expect(refresh.status).toBe(200)
  })

  it('tells a confidential client about its own live tokens', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    const creds = basic(client.clientId, secret)

    // Act
    const access = await call(auth, '/oidc/introspect', {
      form: { token: tokens.access_token },
      headers: creds,
    })
    const refresh = await call(auth, '/oidc/introspect', {
      form: { token: tokens.refresh_token ?? '' },
      headers: creds,
    })

    // Assert
    expect(await access.json()).toMatchObject({
      active: true,
      token_type: 'Bearer',
      client_id: client.clientId,
    })
    expect(await refresh.json()).toMatchObject({ active: true, client_id: client.clientId })
  })

  it('reports a refresh token as inactive once the user revokes the app', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)
    await call(auth, '/oidc/consents/revoke', { cookie, json: { clientId: client.clientId } })

    // Act
    const response = await call(auth, '/oidc/introspect', {
      form: { token: tokens.refresh_token ?? '' },
      headers: basic(client.clientId, secret),
    })

    // Assert
    expect(await response.json()).toEqual({ active: false })
  })

  it('refuses introspection from a public client', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth, 'public')
    const code = await codeFor(auth, cookie, await params(client.clientId))

    // Act
    const response = await call(auth, '/oidc/introspect', {
      form: { token: code, client_id: client.clientId },
    })

    // Assert
    expect(response.status).toBe(401)
  })
})
