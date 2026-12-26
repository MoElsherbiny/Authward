import { afterEach, describe, expect, it, vi } from 'vitest'
import { BASE, jwtAuth } from './fixtures/harness'
import {
  type Auth,
  call,
  codeFor,
  exchange,
  later,
  params,
  provider,
  REDIRECT,
} from './fixtures/oidc'

afterEach(() => vi.useRealTimers())

const register = async (auth: Auth, extra: Record<string, unknown> = {}, headers = {}) => {
  const json = { redirect_uris: [REDIRECT], ...extra }
  const response = await call(auth, '/oidc/register', { json, headers })
  return { status: response.status, body: (await response.json()) as Record<string, unknown> }
}

describe('oidc provider: self-registered clients', () => {
  it('drops unused ones first when the table is full, and never one in use', async () => {
    // Arrange
    const { auth, cookie } = await provider({ maximumClients: 2, dynamicRegistration: {} })
    const used = String((await register(auth)).body.client_id)
    const query = await params(used, { scope: 'openid' })
    const use = async () =>
      (await exchange(auth, { code: await codeFor(auth, cookie, query), client_id: used })).status

    // Act
    const first = await use()
    const flood = []
    for (let count = 0; count < 5; count++) flood.push((await register(auth)).status)
    const after = await use()

    // Assert
    expect(first).toBe(200)
    expect(flood).toEqual([201, 201, 201, 201, 201])
    expect(after).toBe(200)
  })

  it('ends one nobody used after a day', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, database } = await provider({ dynamicRegistration: {} })
    const old = String((await register(auth)).body.client_id)
    later(86_401)

    // Act
    const query = new URLSearchParams(await params(old, { scope: 'openid' }))
    const response = await call(auth, `/oidc/authorize?${query}`)
    await register(auth)

    // Assert
    expect(response.status).toBe(400)
    expect(await database.count({ model: 'oidcClient' })).toBe(1)
  })

  it('lets you decide who may register, by a token for example', async () => {
    // Arrange
    const { auth } = await provider({
      dynamicRegistration: {
        allow: ({ headers, name }) =>
          name === 'Agent' && headers.get('authorization') === 'Bearer initial',
      },
    })

    // Act
    const without = await register(auth, { client_name: 'Agent' })
    const allowed = await register(
      auth,
      { client_name: 'Agent' },
      { authorization: 'Bearer initial' },
    )

    // Assert
    expect(without).toMatchObject({ status: 403, body: { error: 'access_denied' } })
    expect(allowed.status).toBe(201)
  })

  it('keeps the redirect URIs it can use, and takes an app scheme you list', async () => {
    // Arrange
    const uris = ['cursor://anysphere.cursor-mcp/oauth/callback', 'http://localhost:8787/callback']
    const plain = await provider({ dynamicRegistration: {} })
    const listed = await provider({ dynamicRegistration: {}, appSchemes: ['cursor'] })

    // Act
    const some = await register(plain.auth, { redirect_uris: uris })
    const all = await register(listed.auth, { redirect_uris: uris })

    // Assert
    expect(some.body.redirect_uris).toEqual([uris[1]])
    expect(all.body.redirect_uris).toEqual(uris)
    await expect(provider({ appSchemes: ['javascript'] })).rejects.toThrow(/appSchemes/)
  })

  it('answers a bad body in the shape of RFC 7591', async () => {
    // Arrange
    const { auth } = await provider({ dynamicRegistration: {} })

    // Act
    const { status, body } = await register(auth, { redirect_uris: 'https://client.test' })

    // Assert
    expect(status).toBe(400)
    expect(body).toMatchObject({ error: 'invalid_client_metadata' })
  })
})

describe('oidc provider: limits', () => {
  it('leaves room for a server that signs in many users from one address', async () => {
    // Arrange
    const { auth } = jwtAuth(
      { oidcProvider: { loginPage: '/sign-in', consentPage: '/consent' } },
      { advanced: { ipAddressHeaders: ['x-real-ip'] } },
    )
    const send = () =>
      auth.handler(
        new Request(`${BASE}/api/auth/oidc/token`, {
          method: 'POST',
          headers: {
            'content-type': 'application/x-www-form-urlencoded',
            'x-real-ip': '203.0.113.9',
          },
          body: 'grant_type=refresh_token&client_id=x',
        }),
      )

    // Act
    const statuses: number[] = []
    for (let count = 0; count < 601; count++) statuses.push((await send()).status)
    const limited = await send()

    // Assert
    expect(statuses.slice(0, 600).every((status) => status === 401)).toBe(true)
    expect(limited.status).toBe(429)
    expect(await limited.json()).toMatchObject({ error: 'temporarily_unavailable' })
  })
})
