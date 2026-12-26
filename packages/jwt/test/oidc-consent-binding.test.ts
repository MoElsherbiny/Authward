import { describe, expect, it } from 'vitest'
import { BASE } from './fixtures/harness'
import { addClient, authorize, call, codeFor, params, provider } from './fixtures/oidc'

const NOTES = 'https://mcp.test/notes'
const BILLING = 'https://mcp.test/billing'

const infoFor = async (
  auth: Parameters<typeof call>[0],
  location: string,
  cookie: string,
): Promise<Record<string, unknown>> => {
  const request = new URL(location, BASE).searchParams.get('consent_request') ?? ''
  const response = await call(auth, `/oidc/consent?consent_request=${request}`, { cookie })
  return (await response.json()) as Record<string, unknown>
}

describe('oidc provider: what consent covers', () => {
  it('asks again for another API, even with the same scopes, and lists both', async () => {
    // Arrange
    const { auth, cookie } = await provider({ resources: [NOTES, BILLING] })
    const { client } = await addClient(auth)
    const id = client.clientId
    await codeFor(auth, cookie, await params(id, { resource: NOTES }))

    // Act
    const same = await authorize(auth, await params(id, { resource: NOTES }), cookie)
    const other = await authorize(auth, await params(id, { resource: BILLING }), cookie)
    const none = await authorize(auth, await params(id), cookie)
    await codeFor(auth, cookie, await params(id, { resource: BILLING }))
    const list = await (await call(auth, '/oidc/consents', { cookie })).json()

    // Assert
    expect(new URL(same.location).searchParams.get('code')).toBeTruthy()
    expect(other.location).toMatch(/^\/consent/)
    expect(none.location).toMatch(/^\/consent/)
    // Both rows can carry the same millisecond, so their order says nothing.
    expect(list).toMatchObject({
      consents: [
        {
          clientId: id,
          verified: true,
          resources: expect.toSatisfy(
            (all: string[]) => all.length === 2 && all.includes(NOTES) && all.includes(BILLING),
          ),
        },
      ],
    })
  })

  it('always asks for a public app on the device, whatever was agreed before', async () => {
    // Arrange
    const { auth, cookie } = await provider()
    const redirect = 'http://127.0.0.1/cb'
    const { client } = await addClient(auth, 'public', { redirectURIs: [redirect] })
    const query = await params(client.clientId, { redirect_uri: redirect })
    await codeFor(auth, cookie, query)

    // Act
    const again = await authorize(auth, query, cookie)
    const silent = await authorize(auth, { ...query, prompt: 'none' }, cookie)
    const skip = auth.api.updateOidcClient({
      body: { clientId: client.clientId, skipConsent: true },
    })

    // Assert
    expect(again.location).toMatch(/^\/consent/)
    expect(new URL(silent.location).searchParams.get('error')).toBe('consent_required')
    await expect(skip).rejects.toThrow(/skip consent/)
  })

  it.each([
    ['com.example.notes:/cb', 'com.example.notes:', 'app'],
    ['http://127.0.0.1/cb', 'http://127.0.0.1', 'loopback'],
    ['https://client.test/callback', 'https://client.test', 'web'],
  ])('says where %s leads', async (uri, redirectOrigin, redirectKind) => {
    // Arrange
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth, 'public', { redirectURIs: [uri] })
    const query = await params(client.clientId, { redirect_uri: uri })
    const { location } = await authorize(auth, query, cookie)

    // Act
    const info = await infoFor(auth, location, cookie)

    // Assert
    expect(info).toMatchObject({ redirectOrigin, redirectKind, clientOrigin: 'server' })
  })

  it('keeps one consent with every scope when two tabs agree at once', async () => {
    // Arrange
    const { auth, cookie, database } = await provider()
    const { client } = await addClient(auth)
    const first = await params(client.clientId, { scope: 'openid email' })
    const second = await params(client.clientId, { scope: 'openid notes:read' })

    // Act
    await Promise.all([codeFor(auth, cookie, first), codeFor(auth, cookie, second)])

    // Assert
    const rows = await database.findMany({ model: 'oidcConsent' })
    expect(rows).toHaveLength(1)
    expect(new Set(rows[0]?.scopes as string[])).toEqual(new Set(['email', 'notes:read', 'openid']))
  })

  it('takes the trailing slash of a bare origin or leaves it, and signs the listed form', async () => {
    // Arrange
    const { auth, cookie } = await provider({ resources: ['https://mcp.test'] })
    const { client } = await addClient(auth)
    const query = await params(client.clientId, { resource: 'https://mcp.test/' })

    // Act
    const { location } = await authorize(auth, query, cookie)

    // Assert
    expect(await infoFor(auth, location, cookie)).toMatchObject({ resource: 'https://mcp.test' })
  })
})
