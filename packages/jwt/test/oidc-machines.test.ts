import { describe, expect, it } from 'vitest'
import { API, OTHER, machineSetup as setup } from './fixtures/machines'
import {
  addClient,
  basic,
  call,
  codeFor,
  exchange,
  params,
  payloadOf,
  provider,
  type Tokens,
} from './fixtures/oidc'

describe('client credentials for a chosen API', () => {
  it('signs for an API the client was given, at either token route', async () => {
    // Arrange
    const { auth, ask } = await setup()

    // Act
    const own = (await (await ask('/oauth2/token', { resource: API })).json()) as Tokens
    const shared = (await (await ask('/oidc/token', { resource: API })).json()) as Tokens
    const omitted = await ask('/oauth2/token')
    const refused = await ask('/oauth2/token', { resource: OTHER })
    const doc = await (await call(auth, '/.well-known/oauth-authorization-server')).json()

    // Assert
    expect(payloadOf(own.access_token).aud).toBe(API)
    expect(payloadOf(shared.access_token).aud).toBe(API)
    expect(await omitted.json()).toMatchObject({ error: 'invalid_target' })
    expect(await refused.json()).toMatchObject({ error: 'invalid_target' })
    expect(doc).toMatchObject({
      grant_types_supported: ['authorization_code', 'refresh_token', 'client_credentials'],
    })
  })

  it('keeps an old secret working during the overlap only', async () => {
    // Arrange
    const { api, worker, ask } = await setup()
    const { clientId } = worker.client

    // Act
    await api.rotateOAuthClientSecret({ body: { clientId, overlap: 60 } })
    const during = await ask('/oauth2/token', { resource: API })
    await api.rotateOAuthClientSecret({ body: { clientId } })
    const after = await ask('/oauth2/token', { resource: API })

    // Assert
    expect([during.status, after.status]).toEqual([200, 401])
  })
})

describe('an API that asks the provider about tokens', () => {
  it('learns about user and machine tokens meant for it, and no others', async () => {
    // Arrange
    const { auth, cookie } = await provider({ resources: [API, OTHER] })
    const api = await auth.api.createOidcClient({
      body: { name: 'Notes API', type: 'confidential', introspects: [API] },
    })
    const { client, clientSecret } = await addClient(auth)
    const creds = basic(client.clientId, clientSecret ?? '')
    const tokenFor = async (resource: string) => {
      const code = await codeFor(auth, cookie, await params(client.clientId, { resource }))
      return ((await (await exchange(auth, { code }, creds)).json()) as Tokens).access_token
    }
    const ask = async (token: string, headers: Record<string, string>) =>
      (await call(auth, '/oidc/introspect', { form: { token }, headers })).json()
    const asApi = basic(api.client.clientId, api.clientSecret ?? '')
    const mine = await tokenFor(API)
    const other = await tokenFor(OTHER)

    // Act
    const known = await ask(mine, asApi)
    const unknown = await ask(other, asApi)
    const byClient = await ask(mine, creds)
    await call(auth, '/oidc/revoke', { form: { token: mine }, headers: creds })
    const revoked = await ask(mine, asApi)

    // Assert
    expect(known).toMatchObject({ active: true, token_type: 'Bearer', client_id: client.clientId })
    expect(unknown).toEqual({ active: false })
    expect(byClient).toMatchObject({ active: true, aud: API })
    expect(revoked).toEqual({ active: false })
  })

  it('learns that a machine client was turned off', async () => {
    // Arrange
    const { auth, api, worker, ask } = await setup()
    const own = await auth.api.createOidcClient({
      body: { name: 'API', type: 'confidential', introspects: [API] },
    })
    const headers = basic(own.client.clientId, own.clientSecret ?? '')
    const { access_token } = (await (
      await ask('/oauth2/token', { resource: API })
    ).json()) as Tokens
    const look = async () =>
      (await call(auth, '/oidc/introspect', { form: { token: access_token }, headers })).json()

    // Act
    const before = await look()
    await api.updateOAuthClient({ body: { clientId: worker.client.clientId, disabled: true } })

    // Assert
    expect(before).toMatchObject({ active: true, token_use: 'client' })
    expect(await look()).toEqual({ active: false })
  })
})
