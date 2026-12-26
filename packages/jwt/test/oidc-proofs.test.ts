import { describe, expect, it } from 'vitest'
import { BASE } from './fixtures/harness'
import { clientKey } from './fixtures/keys'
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
  REDIRECT,
  type Tokens,
  VERIFIER,
} from './fixtures/oidc'

const API = `${BASE}/api/auth`
const ASSERTION = 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer'

describe('oidc provider: private_key_jwt', () => {
  async function setup() {
    const { auth, cookie } = await provider()
    const key = await clientKey()
    const { client, clientSecret } = await auth.api.createOidcClient({
      body: {
        name: 'Bank',
        type: 'confidential',
        redirectURIs: [REDIRECT],
        scopes: ['openid'],
        jwks: key.jwks,
      },
    })
    const send = async (assertion: string) =>
      exchange(auth, {
        code: await codeFor(auth, cookie, await params(client.clientId, { scope: 'openid' })),
        client_assertion_type: ASSERTION,
        client_assertion: assertion,
      })
    return { auth, cookie, client, clientSecret, key, send }
  }

  it('takes an assertion signed by the client, once', async () => {
    // Arrange
    const { client, clientSecret, key, send } = await setup()
    const assertion = await key.assertion(client.clientId, API)

    // Act
    const first = await send(assertion)
    const again = await send(assertion)

    // Assert
    expect(clientSecret).toBeNull()
    expect(client.type).toBe('confidential')
    expect([first.status, again.status]).toEqual([200, 401])
  })

  it('refuses another key, another audience, a long life and no assertion at all', async () => {
    // Arrange
    const { auth, cookie, client, key, send } = await setup()
    const id = client.clientId

    // Act
    const answers = [
      await send(await (await clientKey()).assertion(id, API)),
      await send(await key.assertion(id, 'https://other.test')),
      await send(await key.assertion(id, API, '1h')),
      await exchange(auth, {
        code: await codeFor(auth, cookie, await params(id, { scope: 'openid' })),
        client_id: id,
      }),
    ]

    // Assert
    expect(answers.map((answer) => answer.status)).toEqual([401, 401, 401, 401])
  })
})

describe('oidc provider: DPoP', () => {
  const TOKEN_URL = `${API}/oidc/token`
  const USERINFO = `${API}/oidc/userinfo`

  async function setup(extra: Record<string, string> = {}) {
    const { auth, cookie } = await provider()
    const { client } = await addClient(auth, 'public')
    const key = await clientKey()
    const code = await codeFor(auth, cookie, await params(client.clientId, extra))
    const form = { code, client_id: client.clientId }
    return { auth, client, key, form }
  }

  it('binds tokens to the key, which userinfo and refresh then ask for', async () => {
    // Arrange
    const { auth, client, key, form } = await setup()
    const thief = await clientKey()

    // Act
    const response = await exchange(auth, form, { dpop: await key.proof('POST', TOKEN_URL) })
    const tokens = (await response.json()) as Tokens
    const token = tokens.access_token
    const ask = async (scheme: string, proof?: string) =>
      (
        await call(auth, '/oidc/userinfo', {
          headers: { authorization: `${scheme} ${token}`, ...(proof ? { dpop: proof } : {}) },
        })
      ).status
    const good = await key.proof('GET', USERINFO, token)
    const statuses = {
      good: await ask('DPoP', good),
      replayed: await ask('DPoP', good),
      bearer: await ask('Bearer'),
      noProof: await ask('DPoP'),
      otherKey: await ask('DPoP', await thief.proof('GET', USERINFO, token)),
      otherToken: await ask('DPoP', await key.proof('GET', USERINFO, 'x')),
      otherUrl: await ask('DPoP', await key.proof('GET', TOKEN_URL, token)),
      old: await ask(
        'DPoP',
        await key.proof('GET', USERINFO, token, Math.floor(Date.now() / 1000) - 300),
      ),
    }
    const refresh = async (proof?: string) =>
      (
        await call(auth, '/oidc/token', {
          form: {
            grant_type: 'refresh_token',
            refresh_token: tokens.refresh_token ?? '',
            client_id: client.clientId,
          },
          headers: proof ? { dpop: proof } : {},
        })
      ).status
    const refreshes = [
      await refresh(),
      await refresh(await thief.proof('POST', TOKEN_URL)),
      await refresh(await key.proof('POST', TOKEN_URL)),
    ]

    // Assert
    expect(tokens.token_type).toBe('DPoP')
    expect(payloadOf(token).cnf).toEqual({ jkt: expect.any(String) })
    expect(statuses).toEqual({
      good: 200,
      replayed: 401,
      bearer: 401,
      noProof: 401,
      otherKey: 401,
      otherToken: 401,
      otherUrl: 401,
      old: 401,
    })
    expect(refreshes).toEqual([400, 400, 200])
  })

  it('gives a code asked for with dpop_jkt only to that key', async () => {
    // Arrange
    const { auth, key, form } = await setup({ dpop_jkt: 'x'.repeat(43) })

    // Act
    const response = await exchange(auth, form, { dpop: await key.proof('POST', TOKEN_URL) })

    // Assert
    expect(await response.json()).toMatchObject({ error: 'invalid_grant' })
  })

  it('names a bad proof', async () => {
    // Arrange
    const { auth, form } = await setup()

    // Act
    const response = await exchange(auth, form, { dpop: 'not.a.proof' })

    // Assert
    expect(await response.json()).toMatchObject({ error: 'invalid_dpop_proof' })
  })
})

describe('oidc provider: pushed authorization requests', () => {
  async function setup() {
    const { auth, cookie } = await provider()
    const { client, clientSecret } = await addClient(auth, 'confidential', { skipConsent: true })
    const headers = basic(client.clientId, clientSecret ?? '')
    const push = async (extra: Record<string, string> = {}) =>
      call(auth, '/oidc/par', { form: await params(client.clientId, extra), headers })
    return { auth, cookie, client, headers, push }
  }

  it('uses the pushed parameters only, for that client, once', async () => {
    // Arrange
    const { auth, cookie, client, headers, push } = await setup()
    const other = await addClient(auth)
    const pushed = await push()
    const { request_uri, expires_in } = (await pushed.json()) as {
      request_uri: string
      expires_in: number
    }
    const query = { client_id: client.clientId, request_uri, state: 'changed' }

    // Act
    const stolen = await authorize(auth, { ...query, client_id: other.client.clientId }, cookie)
    const login = await authorize(auth, query)
    const { location } = await authorize(auth, query, cookie)
    const again = await authorize(auth, query, cookie)
    const code = new URL(location).searchParams.get('code') ?? ''
    const token = await call(auth, '/oidc/token', {
      form: { grant_type: 'authorization_code', code, code_verifier: VERIFIER },
      headers,
    })

    // Assert
    expect(pushed.status).toBe(201)
    expect(expires_in).toBe(600)
    expect(stolen.response.status).toBe(400)
    expect(login.location).toMatch(/^\/sign-in/)
    expect(new URL(location).searchParams.get('state')).toBe('st-123')
    expect(again.response.status).toBe(400)
    expect(token.status).toBe(200)
  })

  it('checks the client and the request when it is pushed', async () => {
    // Arrange
    const { auth, client, push } = await setup()

    // Act
    const badRedirect = await push({ redirect_uri: 'https://evil.test' })
    const noPkce = await push({ code_challenge: '' })
    const noAuth = await call(auth, '/oidc/par', { form: await params(client.clientId) })

    // Assert
    expect(await badRedirect.json()).toMatchObject({ error: 'invalid_redirect_uri' })
    expect(await noPkce.json()).toMatchObject({ error: 'invalid_request' })
    expect(noAuth.status).toBe(401)
  })

  it('never fetches a request_uri from somewhere else', async () => {
    // Arrange
    const { auth, cookie, client } = await setup()
    const query = await params(client.clientId, { request_uri: 'https://evil.test/request' })

    // Act
    const { response } = await authorize(auth, query, cookie)

    // Assert
    expect(await response.json()).toMatchObject({ error: 'request_uri_not_supported' })
  })
})
