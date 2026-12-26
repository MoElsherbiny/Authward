import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OidcProviderOptions } from '../src/oidc/types'
import { BASE } from './fixtures/harness'
import { clientKey } from './fixtures/keys'
import { authorize, call, codeFor, exchange, later, params, provider } from './fixtures/oidc'

const ID = 'https://agent.example.org/oauth/client.json'
const LOOPBACK = 'http://127.0.0.1:3000/callback'
const DOCUMENT = { client_id: ID, client_name: 'Agent', redirect_uris: [LOOPBACK] }

let answer: () => Response
let requests: { url: string; init: RequestInit | undefined }[] = []

beforeEach(() => {
  requests = []
  answer = () => Response.json(DOCUMENT)
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    requests.push({ url: String(url), init })
    return answer()
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const setup = (options: Partial<OidcProviderOptions> = {}) =>
  provider({
    clientIdMetadata: { scopes: ['openid', 'notes:read', 'offline_access'] },
    resolveHost: async () => ['93.184.216.34'],
    ...options,
  })
const query = (extra: Record<string, string> = {}) =>
  params(ID, { redirect_uri: LOOPBACK, scope: 'openid notes:read', ...extra })

describe('oidc provider: client ID metadata documents', () => {
  it('signs a client in by the URL of its document, and tells the user whose word it is', async () => {
    // Arrange
    const { auth, cookie } = await setup()
    const doc = await (await call(auth, '/.well-known/oauth-authorization-server')).json()
    const { location } = await authorize(auth, await query(), cookie)
    const request = new URL(location, BASE).searchParams.get('consent_request') ?? ''

    // Act
    const info = await call(auth, `/oidc/consent?consent_request=${request}`, { cookie })
    const code = await codeFor(auth, cookie, await query())
    const token = await exchange(auth, { code, client_id: ID, redirect_uri: LOOPBACK })
    const list = await (await call(auth, '/oidc/consents', { cookie })).json()

    // Assert
    expect(doc).toMatchObject({ client_id_metadata_document_supported: true })
    expect(await info.json()).toMatchObject({
      clientName: 'Agent',
      verified: false,
      clientOrigin: 'metadata',
      clientHost: 'agent.example.org',
      redirectKind: 'loopback',
    })
    expect(token.status).toBe(200)
    expect(list).toMatchObject({ consents: [{ clientId: ID, clientName: 'Agent' }] })
    // One fetch for the whole flow, without cookies and without following redirects.
    expect(requests).toHaveLength(1)
    expect(requests[0]?.init).toMatchObject({ redirect: 'manual' })
    expect(requests[0]?.init?.headers).toEqual({ accept: 'application/json' })
  })

  it('is off unless turned on', async () => {
    // Arrange
    const { auth, cookie } = await provider()

    // Act
    const { response } = await authorize(auth, await query(), cookie)

    // Assert
    expect(await response.json()).toMatchObject({ error: 'invalid_client' })
    expect(requests).toEqual([])
  })

  it.each([
    ['another client_id', () => Response.json({ ...DOCUMENT, client_id: `${ID}/` })],
    ['no name', () => Response.json({ client_id: ID, redirect_uris: [LOOPBACK] })],
    ['a secret', () => Response.json({ ...DOCUMENT, client_secret: 'x' })],
    [
      'a shared-secret method',
      () => Response.json({ ...DOCUMENT, token_endpoint_auth_method: 'client_secret_basic' }),
    ],
    ['a redirect', () => new Response(null, { status: 302, headers: { location: ID } })],
    ['a missing document', () => new Response('{}', { status: 404 })],
    ['text that is not JSON', () => new Response('<html>')],
    ['more than 5 kilobytes', () => Response.json({ ...DOCUMENT, x: 'x'.repeat(6000) })],
  ])('refuses %s, negatively caches briefly, and asks again after the window', async (_, bad) => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, cookie } = await setup()
    answer = bad

    // Act
    const { response } = await authorize(auth, await query(), cookie)
    answer = () => Response.json(DOCUMENT)
    later(31)
    const { location } = await authorize(auth, await query(), cookie)

    // Assert
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'invalid_client' })
    expect(location).toMatch(/^\/consent/)
  })

  it.each([
    'https://agent.example.org',
    'https://agent.example.org/',
    'https://agent.example.org/a/../client.json',
    'https://agent.example.org/client.json?a=1',
    'https://agent.example.org/client.json#a',
    'https://user@agent.example.org/client.json',
    'https://agent.example.org:8443/client.json',
    'https://127.0.0.1/client.json',
    'https://localhost/client.json',
    'https://metadata.internal/client.json',
  ])('never fetches %s', async (id) => {
    // Arrange
    const { auth, cookie } = await setup()

    // Act
    const { response } = await authorize(auth, { ...(await query()), client_id: id }, cookie)

    // Assert
    expect(await response.json()).toMatchObject({ error: 'invalid_client' })
    expect(requests).toEqual([])
  })

  it('never calls a public name that points inside, nor a host that is not allowed', async () => {
    // Arrange
    const inside = await setup({ resolveHost: async () => ['93.184.216.34', '169.254.169.254'] })
    const listed = await setup({ clientIdMetadata: { allowedHosts: ['trusted.example'] } })

    // Act
    const answers = [
      await authorize(inside.auth, await query(), inside.cookie),
      await authorize(listed.auth, await query({ scope: 'openid' }), listed.cookie),
    ]

    // Assert
    expect(answers.map(({ response }) => response.status)).toEqual([400, 400])
    expect(requests).toEqual([])
  })

  it('answers 503 while the document can not be reached, also at the token route', async () => {
    // Arrange
    const { auth, cookie } = await setup()
    answer = () => new Response(null, { status: 502 })

    // Act
    const { response } = await authorize(auth, await query(), cookie)
    const token = await exchange(auth, { code: 'x', client_id: ID })

    // Assert
    expect(response.status).toBe(503)
    expect(token.status).toBe(503)
    expect(await token.json()).toMatchObject({ error: 'temporarily_unavailable' })
  })

  it('keeps a copy as long as the cache headers say, between 5 minutes and a day', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, cookie } = await setup()
    answer = () => Response.json(DOCUMENT, { headers: { 'cache-control': 'public, max-age=3600' } })
    const ask = async () => authorize(auth, await query(), cookie)

    // Act
    await ask()
    later(3000)
    await ask()
    const cached = requests.length
    later(700)
    await ask()

    // Assert
    expect(cached).toBe(1)
    expect(requests).toHaveLength(2)
  })

  it('checks a client that signs its requests against the keys in its document', async () => {
    // Arrange
    const { auth, cookie } = await setup()
    const key = await clientKey()
    const web = 'https://agent.example.org/callback'
    answer = () =>
      Response.json({
        ...DOCUMENT,
        redirect_uris: [web],
        token_endpoint_auth_methods_supported: ['private_key_jwt'],
        jwks: key.jwks,
      })
    const send = async (extra: Record<string, string>) => {
      const code = await codeFor(auth, cookie, await query({ redirect_uri: web }))
      return exchange(auth, { code, redirect_uri: web, ...extra })
    }

    // Act
    const bare = await send({ client_id: ID })
    const signed = await send({
      client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
      client_assertion: await key.assertion(ID, `${BASE}/api/auth`),
    })

    // Assert
    expect([bare.status, signed.status]).toEqual([401, 200])
  })
})
