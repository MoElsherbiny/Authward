import { describe, expect, it } from 'vitest'
import { BASE } from './fixtures/harness'
import { clientKey } from './fixtures/keys'
import {
  type Auth,
  addClient,
  authorize,
  basic,
  call,
  exchange,
  params,
  provider,
  VERIFIER,
} from './fixtures/oidc'

const PAR = '/oidc/par'
const PAR_URL = `${BASE}/api/auth${PAR}`

/** Posts a form as it is written, so a parameter can appear twice. */
const postRaw = (auth: Auth, path: string, body: string, headers: Record<string, string> = {}) =>
  auth.handler(
    new Request(`${BASE}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
      body,
    }),
  )

async function setup() {
  const { auth, cookie } = await provider()
  const { client, clientSecret } = await addClient(auth, 'confidential', { skipConsent: true })
  const creds = basic(client.clientId, clientSecret ?? '')
  const push = async (extra: Record<string, string> = {}, headers: Record<string, string> = {}) =>
    call(auth, PAR, {
      form: await params(client.clientId, extra),
      headers: { ...creds, ...headers },
    })
  return { auth, cookie, client, creds, push }
}

describe('oidc provider: what a pushed request is checked for', () => {
  it.each([
    ['a request object', { request: 'a.b.c' }, 'request_not_supported'],
    ['another response type', { response_type: 'token' }, 'unsupported_response_type'],
    ['another response mode', { response_mode: 'fragment' }, 'invalid_request'],
    ['a plain PKCE challenge', { code_challenge_method: 'plain' }, 'invalid_request'],
    ['a max_age that is not a number', { max_age: '-1' }, 'invalid_request'],
    ['a dpop_jkt that is no thumbprint', { dpop_jkt: 'short' }, 'invalid_request'],
    ['an unknown prompt', { prompt: 'create' }, 'invalid_request'],
    ['prompt=none beside another', { prompt: 'none login' }, 'invalid_request'],
    ['no scope', { scope: '' }, 'invalid_scope'],
    ['a scope of spaces only', { scope: '  ' }, 'invalid_scope'],
    ['a pushed request_uri', { request_uri: 'urn:x' }, 'invalid_request'],
    ['a parameter that is too long', { state: 's'.repeat(3000) }, 'invalid_request'],
  ])('refuses %s', async (_, extra, error) => {
    // Arrange
    const { push } = await setup()

    // Act
    const response = await push(extra)

    // Assert
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error })
  })

  it('needs a form, and each parameter once', async () => {
    // Arrange
    const { auth, client, creds } = await setup()
    const form = new URLSearchParams(await params(client.clientId)).toString()

    // Act
    const json = await call(auth, PAR, { json: await params(client.clientId), headers: creds })
    const state = await postRaw(auth, PAR, `${form}&state=other`, creds)
    const id = await postRaw(auth, PAR, `${form}&client_id=other`, creds)

    // Assert
    expect([json.status, state.status, id.status]).toEqual([400, 400, 400])
    expect(await state.json()).toMatchObject({
      error: 'invalid_request',
      error_description: 'state is repeated or too long.',
    })
    expect(await id.json()).toMatchObject({
      error_description: 'client_id is repeated or too long.',
    })
  })

  it('leaves state and nonce out of the answer when the client sent none', async () => {
    // Arrange
    const { auth, cookie, client, push } = await setup()
    const pushed = await push({ state: '', nonce: '' })
    const { request_uri } = (await pushed.json()) as { request_uri: string }

    // Act
    const { location } = await authorize(auth, { client_id: client.clientId, request_uri }, cookie)

    // Assert
    const answer = new URL(location).searchParams
    expect(answer.get('code')).toBeTruthy()
    expect(answer.has('state')).toBe(false)
  })
})

describe('oidc provider: a DPoP proof on a pushed request', () => {
  it('ties the code to the key, so no other key can use it', async () => {
    // Arrange
    const { auth, cookie, client, creds, push } = await setup()
    const key = await clientKey()
    const thief = await clientKey()
    const tokenUrl = `${BASE}/api/auth/oidc/token`
    const codeWith = async () => {
      const pushed = await push({}, { dpop: await key.proof('POST', PAR_URL) })
      const { request_uri } = (await pushed.json()) as { request_uri: string }
      const query = { client_id: client.clientId, request_uri }
      const { location } = await authorize(auth, query, cookie)
      return new URL(location).searchParams.get('code') ?? ''
    }
    const use = async (headers: Record<string, string>) =>
      (await exchange(auth, { code: await codeWith() }, { ...creds, ...headers })).status

    // Act
    const statuses = [
      await use({}),
      await use({ dpop: await thief.proof('POST', tokenUrl) }),
      await use({ dpop: await key.proof('POST', tokenUrl) }),
    ]

    // Assert
    expect(statuses).toEqual([400, 400, 200])
  })

  it('refuses a bad proof, and a dpop_jkt of another key', async () => {
    // Arrange
    const { push } = await setup()
    const key = await clientKey()

    // Act
    const bad = await push({}, { dpop: 'not.a.proof' })
    const mixed = await push(
      { dpop_jkt: 'x'.repeat(43) },
      { dpop: await key.proof('POST', PAR_URL) },
    )

    // Assert
    expect(await bad.json()).toMatchObject({ error: 'invalid_dpop_proof' })
    expect(await mixed.json()).toMatchObject({ error: 'invalid_dpop_proof' })
  })
})

describe('oidc provider: token and resource route input', () => {
  it('names what is missing from a token request', async () => {
    // Arrange
    const { auth, creds } = await setup()
    const ask = async (form: Record<string, string>) =>
      (await call(auth, '/oidc/token', { form, headers: creds })).json()

    // Act
    const answers = [
      await ask({ code: 'x' }),
      await ask({ grant_type: 'password' }),
      await ask({ grant_type: 'authorization_code', code_verifier: VERIFIER }),
      await ask({ grant_type: 'refresh_token' }),
      await ask({ grant_type: 'authorization_code', code: 'unknown', code_verifier: VERIFIER }),
      await ask({ grant_type: 'refresh_token', refresh_token: 'unknown' }),
    ]

    // Assert
    expect(answers.map((answer) => (answer as { error: string }).error)).toEqual([
      'invalid_request',
      'unsupported_grant_type',
      'invalid_request',
      'invalid_request',
      'invalid_grant',
      'invalid_grant',
    ])
  })

  it.each(['/oidc/revoke', '/oidc/introspect'])('checks the form sent to %s', async (path) => {
    // Arrange
    const { auth, creds } = await setup()

    // Act
    const json = await call(auth, path, { json: { token: 'x' }, headers: creds })
    const twice = await postRaw(auth, path, 'token=a&token=b', creds)
    const none = await call(auth, path, { form: { token_type_hint: 'x' }, headers: creds })
    const stranger = await call(auth, path, { form: { token: 'x' } })

    // Assert
    expect([json.status, twice.status, none.status, stranger.status]).toEqual([400, 400, 400, 401])
    expect(await none.json()).toMatchObject({ error_description: 'token is required.' })
  })
})
