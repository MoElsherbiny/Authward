import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BASE } from './fixtures/harness'
import { clientKey } from './fixtures/keys'
import { authorize, codeFor, exchange, later, params, provider } from './fixtures/oidc'

const ID = 'https://agent.example.org/oauth/client.json'
const KEYS = 'https://keys.example.org/jwks.json'
const WEB = 'https://agent.example.org/callback'
const ASSERTION = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'
const DOCUMENT = { client_id: ID, client_name: 'Agent', redirect_uris: [WEB] }
const SIGNED = { ...DOCUMENT, token_endpoint_auth_method: 'private_key_jwt', jwks_uri: KEYS }

type Answers = Record<string, () => Response | Promise<Response>>
let answers: Answers = {}
let requests: string[] = []

beforeEach(() => {
  requests = []
  answers = { [ID]: () => Response.json(SIGNED) }
  vi.stubGlobal('fetch', async (url: string) => {
    requests.push(String(url))
    return (await answers[String(url)]?.()) ?? new Response(null, { status: 404 })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const setup = (resolveHost: (host: string) => Promise<string[]> = async () => ['93.184.216.34']) =>
  provider({
    clientIdMetadata: { scopes: ['openid', 'notes:read', 'offline_access'] },
    resolveHost,
  })
const query = (extra: Record<string, string> = {}) =>
  params(ID, { redirect_uri: WEB, scope: 'openid', ...extra })

describe('oidc provider: keys at the jwks_uri of a metadata document', () => {
  it('fetches the keys once and takes only assertions they verify', async () => {
    // Arrange
    const { auth, cookie } = await setup()
    const key = await clientKey()
    const thief = await clientKey()
    answers[KEYS] = () => Response.json(key.jwks)
    const send = async (assertion: string) =>
      exchange(auth, {
        code: await codeFor(auth, cookie, await query()),
        redirect_uri: WEB,
        client_assertion_type: ASSERTION,
        client_assertion: assertion,
      })

    // Act
    const forged = await send(await thief.assertion(ID, `${BASE}/api/auth`))
    const signed = await send(await key.assertion(ID, `${BASE}/api/auth`))

    // Assert
    expect([forged.status, signed.status]).toEqual([401, 200])
    expect(requests).toEqual([ID, KEYS])
  })

  it.each([
    ['is missing', () => new Response(null, { status: 404 })],
    ['redirects', () => new Response(null, { status: 302, headers: { location: ID } })],
    ['is empty', () => new Response(null, { status: 200 })],
    ['is not JSON', () => new Response('<html>')],
    ['holds no key list', () => Response.json({ keys: 'none' })],
    ['is over 5 kilobytes', () => Response.json({ keys: [], x: 'x'.repeat(6000) })],
  ])('refuses the client when the key set %s', async (_, bad) => {
    // Arrange
    const { auth, cookie } = await setup()
    answers[KEYS] = bad

    // Act
    const { response } = await authorize(auth, await query(), cookie)

    // Assert
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'invalid_client' })
    expect(requests).toEqual([ID, KEYS])
  })

  it.each([
    'http://keys.example.org/jwks.json',
    'https://localhost/jwks.json',
    'https://169.254.169.254/jwks.json',
    'not a url',
  ])('never fetches keys from %s', async (uri) => {
    // Arrange
    const { auth, cookie } = await setup()
    answers[ID] = () => Response.json({ ...SIGNED, jwks_uri: uri })

    // Act
    const { response } = await authorize(auth, await query(), cookie)

    // Assert
    expect(await response.json()).toMatchObject({ error: 'invalid_client' })
    expect(requests).toEqual([ID])
  })

  it('never fetches keys from a public name that points inside', async () => {
    // Arrange
    const { auth, cookie } = await setup(async (host) =>
      host === 'keys.example.org' ? ['10.0.0.5'] : ['93.184.216.34'],
    )

    // Act
    const { response } = await authorize(auth, await query(), cookie)

    // Assert
    expect(await response.json()).toMatchObject({ error: 'invalid_client' })
    expect(requests).toEqual([ID])
  })

  it('answers 503 while the keys can not be reached, and works once they can', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, cookie } = await setup()
    const key = await clientKey()
    answers[KEYS] = () => {
      throw new TypeError('fetch failed')
    }

    // Act
    const down = await authorize(auth, await query(), cookie)
    answers[KEYS] = () => Response.json(key.jwks)
    later(31)
    const up = await authorize(auth, await query(), cookie)

    // Assert
    expect(down.response.status).toBe(503)
    expect(up.location).toMatch(/^\/consent/)
  })
})

describe('oidc provider: what a metadata document may say', () => {
  it.each([
    ['both jwks and jwks_uri', { ...SIGNED, jwks: { keys: [{ kty: 'EC' }] } }],
    ['private_key_jwt without keys', { ...SIGNED, jwks_uri: undefined }],
    [
      'a key with its private part',
      { ...SIGNED, jwks_uri: undefined, jwks: { keys: [{ kty: 'EC', d: 'secret' }] } },
    ],
    ['an unknown way to sign in', { ...DOCUMENT, token_endpoint_auth_method: 'tls_client_auth' }],
    ['no code grant', { ...DOCUMENT, grant_types: ['refresh_token'] }],
    ['no code response', { ...DOCUMENT, response_types: ['token'] }],
    ['only scopes it may not have', { ...DOCUMENT, scope: 'admin' }],
    ['only a redirect that is not allowed', { ...DOCUMENT, redirect_uris: ['http://a.test/cb'] }],
  ])('refuses %s', async (_, body) => {
    // Arrange
    const { auth, cookie } = await setup()
    answers[ID] = () => Response.json(body)

    // Act
    const { response } = await authorize(auth, await query(), cookie)

    // Assert
    expect(await response.json()).toMatchObject({ error: 'invalid_client' })
    expect(requests).toEqual([ID])
  })

  it('gives only the scopes it lists, and offline_access only with the refresh grant', async () => {
    // Arrange
    const plain = await setup()
    const refreshing = await setup()
    const scope = 'openid offline_access'
    const outcome = async ({ auth, cookie }: typeof plain, asked: string) => {
      const { location } = await authorize(auth, await query({ scope: asked }), cookie)
      return new URL(location, BASE).searchParams.get('error')
    }

    // Act
    answers[ID] = () => Response.json({ ...DOCUMENT, scope })
    const offline = await outcome(plain, scope)
    const unlisted = await outcome(plain, 'openid notes:read')
    answers[ID] = () =>
      Response.json({
        ...DOCUMENT,
        scope,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      })
    const allowed = await outcome(refreshing, scope)

    // Assert
    expect([offline, unlisted, allowed]).toEqual(['invalid_scope', 'invalid_scope', null])
  })

  it('keeps a no-store document for the shortest time', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, cookie } = await setup()
    answers[ID] = () => Response.json(DOCUMENT, { headers: { 'cache-control': 'no-store' } })
    const ask = async () => authorize(auth, await query(), cookie)

    // Act
    await ask()
    later(299)
    await ask()
    const kept = requests.length
    later(2)
    await ask()

    // Assert
    expect(kept).toBe(1)
    expect(requests).toHaveLength(2)
  })

  it('stores one copy when two requests fetch the document at the same moment', async () => {
    // Arrange
    const { auth, cookie, database } = await setup()
    let release = () => {}
    const both = new Promise<void>((resolve) => {
      release = resolve
    })
    answers[ID] = async () => {
      if (requests.length === 2) release()
      await both
      return Response.json(DOCUMENT)
    }
    const ask = async () => (await authorize(auth, await query(), cookie)).location

    // Act
    const locations = await Promise.all([ask(), ask()])

    // Assert
    expect(requests).toEqual([ID, ID])
    expect(locations.map((location) => location.split('?')[0])).toEqual(['/consent', '/consent'])
    expect(await database.findMany({ model: 'oidcClientDocument' })).toHaveLength(1)
  })

  it('answers 503 when the host of the document can not be looked up', async () => {
    // Arrange
    const { auth, cookie } = await setup(async () => {
      throw new Error('SERVFAIL')
    })

    // Act
    const { response } = await authorize(auth, await query(), cookie)

    // Assert
    expect(response.status).toBe(503)
    expect(requests).toEqual([])
  })
})
