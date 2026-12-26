import { describe, expect, it } from 'vitest'
import { addClient, basic, call, provider, REDIRECT, signedInTokens } from './fixtures/oidc'

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

describe('oidc provider: the user’s apps', () => {
  it('lists the apps a user let in, and revoking one cuts off its tokens at once', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, secret, tokens } = await signedInTokens(auth, cookie)

    // Act
    const list = await call(auth, '/oidc/consents', { cookie })
    const revoke = await call(auth, '/oidc/consents/revoke', {
      cookie,
      json: { clientId: client.clientId },
    })
    const userinfo = await call(auth, '/oidc/userinfo', { headers: bearer(tokens.access_token) })
    const refresh = await call(auth, '/oidc/token', {
      form: { grant_type: 'refresh_token', refresh_token: tokens.refresh_token ?? '' },
      headers: basic(client.clientId, secret),
    })

    // Assert
    const { consents } = (await list.json()) as {
      consents: { clientId: string; scopes: string[] }[]
    }
    expect(consents).toHaveLength(1)
    expect(consents[0]?.clientId).toBe(client.clientId)
    expect(revoke.status).toBe(200)
    expect(userinfo.status).toBe(401)
    expect(refresh.status).toBe(400)
  })

  it('needs a session to list or revoke apps', async () => {
    // Arrange
    const { auth } = await provider()

    // Act
    const list = await call(auth, '/oidc/consents')
    const revoke = await call(auth, '/oidc/consents/revoke', { json: { clientId: 'agoc_x' } })

    // Assert
    expect(list.status).toBe(401)
    expect(revoke.status).toBe(401)
  })
})

describe('oidc provider: client admin', () => {
  it('keeps client admin on the server only', async () => {
    // Arrange
    const { auth, cookie } = await provider()

    // Act
    const response = await call(auth, '/oidc/client/create', {
      cookie,
      json: { name: 'x', type: 'public', redirectURIs: [REDIRECT], scopes: ['openid'] },
    })

    // Assert
    expect(response.status).toBe(404)
  })

  it('shows the secret once, stores only its hash and lists clients without it', async () => {
    // Arrange
    const { auth, database } = await provider()

    // Act
    const created = await addClient(auth)
    const { clients } = await auth.api.listOidcClients({})
    const rows = (await database.findMany({ model: 'oidcClient' })) as { secretHash: string }[]

    // Assert
    expect(created.clientSecret).toMatch(/^agos_/)
    expect(created.client.clientId).toMatch(/^agoc_/)
    expect(JSON.stringify(clients)).not.toContain(created.clientSecret ?? 'x')
    expect(rows[0]?.secretHash).not.toBe(created.clientSecret)
  })

  it.each([
    ['an http redirect off loopback', { redirectURIs: ['http://client.test/cb'] }],
    ['a redirect with a fragment', { redirectURIs: ['https://client.test/cb#x'] }],
    ['a wildcard redirect', { redirectURIs: ['https://*.client.test/cb'] }],
    ['an unknown scope', { scopes: ['openid', 'admin'] }],
  ])('refuses %s', async (_, extra) => {
    // Arrange
    const { auth } = await provider()

    // Act
    const attempt = addClient(auth, 'confidential', extra)

    // Assert
    await expect(attempt).rejects.toThrow()
  })

  it('takes a native app’s private-use redirect for a public client only', async () => {
    // Arrange
    const { auth } = await provider()
    const native = { redirectURIs: ['com.example.notes:/callback'] }

    // Act
    const publicClient = await addClient(auth, 'public', native)
    const confidential = addClient(auth, 'confidential', native)

    // Assert
    expect(publicClient.client.redirectURIs).toEqual(native.redirectURIs)
    await expect(confidential).rejects.toThrow()
  })

  it('cuts off consents and tokens when scopes shrink, and deletes cleanly', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client, tokens } = await signedInTokens(auth, cookie)

    // Act
    await auth.api.updateOidcClient({ body: { clientId: client.clientId, scopes: ['openid'] } })
    const userinfo = await call(auth, '/oidc/userinfo', { headers: bearer(tokens.access_token) })
    const deleted = await auth.api.deleteOidcClient({ body: { clientId: client.clientId } })
    const { clients } = await auth.api.listOidcClients({})

    // Assert
    expect(userinfo.status).toBe(401)
    expect(deleted.status).toBe(true)
    expect(clients).toHaveLength(0)
  })

  it('stops at maximumClients', async () => {
    // Arrange
    const { auth } = await provider({ maximumClients: 1 })
    await addClient(auth)

    // Act
    const second = addClient(auth)

    // Assert
    await expect(second).rejects.toThrow()
  })
})
