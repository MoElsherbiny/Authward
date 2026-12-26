import { decodeProtectedHeader } from 'jose'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OidcProviderOptions } from '../src/oidc/types'
import { BASE } from './fixtures/harness'
import {
  addClient,
  basic,
  call,
  codeFor,
  exchange,
  params,
  payloadOf,
  provider,
} from './fixtures/oidc'

const DONE = 'https://client.test/signed-out'
const HOOK = 'https://client.test/backchannel'

afterEach(() => vi.unstubAllGlobals())

async function setup(options: Partial<OidcProviderOptions> = {}) {
  const sent: { url: string; token: string }[] = []
  let status = 200
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const token = new URLSearchParams(String(init.body)).get('logout_token') ?? ''
    sent.push({ url: String(url), token })
    return new Response(null, { status })
  })
  const { auth, cookie, database } = await provider({
    resolveHost: async () => ['93.184.216.34'],
    ...options,
  })
  const { client, clientSecret } = await addClient(auth, 'confidential', { skipConsent: true })
  const { clientId } = client
  await auth.api.updateOidcClient({
    body: { clientId, postLogoutRedirectURIs: [DONE], backchannelLogoutURI: HOOK },
  })
  const code = await codeFor(auth, cookie, await params(clientId))
  const headers = basic(clientId, clientSecret ?? '')
  const tokens = (await (await exchange(auth, { code }, headers)).json()) as { id_token: string }
  const logout = (query: Record<string, string>, as: string | undefined = cookie) =>
    call(auth, `/oidc/logout?${new URLSearchParams(query)}`, as ? { cookie: as } : {})
  const signedIn = async () =>
    (await (await call(auth, '/get-session', { cookie })).json()) !== null
  const fail = () => {
    status = 500
  }
  return {
    auth,
    cookie,
    database,
    clientId,
    idToken: tokens.id_token,
    logout,
    signedIn,
    sent,
    fail,
  }
}

const withoutPage = { post_logout_redirect_uri: DONE, state: 's1' }

describe('oidc provider: logout started by an app', () => {
  it('signs out at once with an ID token of this session, and sends the user back', async () => {
    // Arrange
    const { logout, idToken, signedIn, auth } = await setup()

    // Act
    const response = await logout({ ...withoutPage, id_token_hint: idToken })
    const doc = await (await call(auth, '/.well-known/openid-configuration')).json()

    // Assert
    expect(response.headers.get('location')).toBe(`${DONE}?state=s1`)
    expect(await signedIn()).toBe(false)
    expect(doc).toMatchObject({
      end_session_endpoint: `${BASE}/api/auth/oidc/logout`,
      backchannel_logout_supported: true,
      backchannel_logout_session_supported: true,
    })
  })

  it('asks first without a hint, on a page that needs no script', async () => {
    // Arrange
    const { auth, cookie, logout, clientId, signedIn } = await setup()

    // Act
    const page = await logout({ ...withoutPage, client_id: clientId })
    const html = await page.text()
    const still = await signedIn()
    const request = /name="logout_request" value="([^"]+)"/.exec(html)?.[1] ?? ''
    const answer = await call(auth, '/oidc/logout/confirm', {
      cookie,
      form: { logout_request: request },
    })

    // Assert
    expect(page.headers.get('content-type')).toContain('text/html')
    expect(page.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(html).toContain('Notes app')
    expect(still).toBe(true)
    expect(answer.status).toBe(303)
    expect(answer.headers.get('location')).toBe(`${DONE}?state=s1`)
    expect(await signedIn()).toBe(false)
  })

  it('gives your own page what it needs, and refuses a forged answer', async () => {
    // Arrange
    const { auth, cookie, logout, clientId, signedIn } = await setup({ logoutPage: '/signing-out' })
    const page = await logout({ ...withoutPage, client_id: clientId })
    const at = new URL(page.headers.get('location') ?? '', BASE)
    const logoutRequest = at.searchParams.get('logout_request') ?? ''

    // Act
    const link = `/oidc/logout/confirm?${new URLSearchParams({ logout_request: logoutRequest })}`
    const info = await call(auth, link, { cookie })
    const forged = await call(auth, '/oidc/logout/confirm', {
      cookie,
      json: { logout_request: logoutRequest },
      headers: { origin: 'https://evil.test' },
    })
    const kept = await signedIn()
    const answer = await call(auth, '/oidc/logout/confirm', {
      cookie,
      json: { logout_request: logoutRequest },
    })

    // Assert
    expect(at.pathname).toBe('/signing-out')
    expect(await info.json()).toEqual({
      clientName: 'Notes app',
      redirectOrigin: 'https://client.test',
    })
    expect(forged.status).toBe(403)
    expect(kept).toBe(true)
    expect(await answer.json()).toEqual({ redirectTo: `${DONE}?state=s1` })
  })

  it('never sends the user to an address the client did not register', async () => {
    // Arrange
    const { logout, idToken, signedIn } = await setup()

    // Act
    const answers = [
      await logout({ id_token_hint: idToken, post_logout_redirect_uri: `${DONE}/x` }),
      await logout({ post_logout_redirect_uri: DONE }),
      await logout({ id_token_hint: idToken, client_id: 'agoc_other' }),
    ]

    // Assert
    expect(answers.map((a) => a.status)).toEqual([400, 400, 400])
    expect(answers.map((a) => a.headers.get('location'))).toEqual([null, null, null])
    expect(await signedIn()).toBe(true)
  })

  it('sends a posted request on as a sealed link without leaking id_token_hint', async () => {
    // Arrange
    const { auth, cookie, idToken, signedIn } = await setup()

    // Act
    const response = await call(auth, '/oidc/logout', {
      form: { id_token_hint: idToken },
      headers: { origin: 'https://client.test' },
    })
    const location = response.headers.get('location') ?? ''
    const done = await call(auth, location.slice(`${BASE}/api/auth`.length), { cookie })

    // Assert
    expect(response.status).toBe(303)
    expect(location).toContain('/api/auth/oidc/logout?logout_post=')
    expect(location).not.toContain('id_token_hint')
    expect(location).not.toContain(idToken)
    expect(done.status).toBe(302)
    expect(await signedIn()).toBe(false)
  })
})

describe('oidc provider: back-channel logout', () => {
  it('tells the app once with a signed logout token when the user signs out', async () => {
    // Arrange
    const { auth, cookie, sent, clientId, idToken } = await setup()

    // Act
    await call(auth, '/sign-out', { method: 'POST', cookie })
    await call(auth, '/sign-out', { method: 'POST', cookie })

    // Assert
    expect(sent.map(({ url }) => url)).toEqual([HOOK])
    const token = sent[0]?.token ?? ''
    const claims = payloadOf(token)
    const { sid, sub } = payloadOf(idToken)
    expect(decodeProtectedHeader(token)).toMatchObject({ typ: 'logout+jwt', alg: 'ES256' })
    expect(claims).toMatchObject({ iss: `${BASE}/api/auth`, aud: clientId, sub, sid })
    expect(claims.events).toEqual({ 'http://schemas.openid.net/event/backchannel-logout': {} })
    expect(claims.nonce).toBeUndefined()
    expect(Number(claims.exp) - Number(claims.iat)).toBeLessThanOrEqual(120)
    expect(claims.jti).toEqual(expect.any(String))
  })

  it('tells it too when every session is ended, but not for a session that goes on', async () => {
    // Arrange
    const { auth, cookie, sent } = await setup()

    // Act
    await call(auth, '/revoke-other-sessions', {
      json: { password: 'correct horse battery' },
      cookie,
    })
    const others = sent.length
    await call(auth, '/revoke-sessions', { method: 'POST', cookie })

    // Assert
    expect(others).toBe(0)
    expect(sent).toHaveLength(1)
  })

  it('never lets a failing app stop the sign-out', async () => {
    // Arrange
    const { auth, cookie, sent, fail, signedIn } = await setup()
    fail()

    // Act
    const answer = await call(auth, '/sign-out', { method: 'POST', cookie })

    // Assert
    expect(answer.status).toBe(200)
    expect(sent).toHaveLength(1)
    expect(await signedIn()).toBe(false)
  })

  it('never calls an address inside your network', async () => {
    // Arrange
    const { auth, cookie, sent, clientId } = await setup({ resolveHost: async () => ['10.0.0.5'] })

    // Act
    await call(auth, '/sign-out', { method: 'POST', cookie })
    const register = auth.api.updateOidcClient({
      body: { clientId, backchannelLogoutURI: 'http://169.254.169.254/x' },
    })

    // Assert
    expect(sent).toEqual([])
    await expect(register).rejects.toThrow(/backchannelLogoutURI/)
  })
})
