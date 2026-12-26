import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearJwksCache } from '../../src/oauth/id-token'
import { apple, github, google } from '../../src/social-providers'
import { BASE, request } from '../fixtures/email-auth'
import { MockProvider } from '../fixtures/mock-provider'
import { callback, cookiesFrom, oauthAuth, signInWith, startSignIn } from '../fixtures/oauth-auth'
import { PROVIDER_CASES } from '../fixtures/provider-cases'

afterEach(() => {
  clearJwksCache()
  vi.useRealTimers()
})

const routesOf = (id: string) => {
  const found = PROVIDER_CASES.find((item) => item.id === id)
  if (!found) throw new Error(`no case ${id}`)
  return found.routes
}
const ada = { sub: '7', email: 'ada@example.com', emailVerified: true, name: 'Ada' }

async function signedIn(id: 'google' | 'github') {
  const mock = new MockProvider(routesOf(id))
  const make = id === 'google' ? google : github
  const { auth, adapter } = oauthAuth(
    [make({ clientId: mock.clientId, clientSecret: mock.clientSecret })],
    mock,
  )
  const { response } = await signInWith(auth, mock, ada, { provider: id })
  const cookie = cookiesFrom(response)
  const token = (providerId = id) =>
    auth.api.getAccessToken({ body: { providerId }, headers: { cookie } })
  return { auth, adapter, mock, cookie, token }
}

describe('provider tokens', () => {
  it('stores tokens encrypted and hands the access token via auth.api only (not HTTP)', async () => {
    // Arrange
    const { auth, adapter, cookie, token } = await signedIn('github')

    // Act
    const body = await token()
    const httpGet = await auth.handler(
      request('/get-access-token', { body: { providerId: 'github' }, cookie }),
    )
    const httpRefresh = await auth.handler(
      request('/refresh-token', { body: { providerId: 'github' }, cookie }),
    )

    // Assert
    const stored = adapter.tables.account?.[0]
    expect(httpGet.status).toBe(404)
    expect(httpRefresh.status).toBe(404)
    expect(body.accessToken).toMatch(/^at-/)
    expect(stored?.accessToken).not.toBe(body.accessToken)
    // The sealed form: a 12-byte IV, a dot, then the ciphertext. A plain token has no dot.
    expect(stored?.refreshToken).toMatch(/^[\w-]{16}\.[\w-]+$/)
    expect(body.scopes).toContain('email')
  })

  it('refreshes an access token that is about to run out', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { token, mock } = await signedIn('google')
    const before = await token()
    vi.setSystemTime(Date.now() + 3600_000)

    // Act
    const after = await token()

    // Assert
    expect(after.accessToken).not.toBe(before.accessToken)
    expect(mock.requests.some((r) => r.body?.get('grant_type') === 'refresh_token')).toBe(true)
  })

  it('refreshes on request, and reports an account the user does not have', async () => {
    // Arrange
    const { auth, cookie, token } = await signedIn('github')
    const before = await token()

    // Act
    const after = await auth.api.refreshToken({
      body: { providerId: 'github' },
      headers: { cookie },
    })
    const missing = await token('google').catch((error: unknown) => error)

    // Assert
    expect(after.accessToken).not.toBe(before.accessToken)
    expect(missing).toMatchObject({ code: 'ACCOUNT_NOT_FOUND' })
  })

  it('reports a failed refresh when the provider refuses it', async () => {
    // Arrange
    const { auth, cookie, mock } = await signedIn('github')
    Object.defineProperty(mock, 'clientSecret', { value: 'rotated' })

    // Act
    const failed = await auth.api
      .refreshToken({ body: { providerId: 'github' }, headers: { cookie } })
      .catch((error: unknown) => error)

    // Assert
    expect(failed).toMatchObject({ code: 'TOKEN_REFRESH_FAILED' })
  })
})

describe('native sign-in with an ID token', () => {
  it('signs in with a valid ID token and refuses a forged one', async () => {
    // Arrange
    const mock = new MockProvider(routesOf('google'))
    const { auth } = oauthAuth([google({ clientId: mock.clientId, clientSecret: 'x' })], mock)
    const now = Math.floor(Date.now() / 1000)
    const claims = {
      iss: 'https://accounts.google.com',
      aud: mock.clientId,
      sub: 'n-1',
      email: 'ada@example.com',
      email_verified: true,
      exp: now + 300,
      iat: now,
      nonce: 'abc',
    }
    const token = await mock.signIdToken(claims)
    const forged = await new MockProvider(routesOf('google')).signIdToken(claims)
    const body = (t: string) => ({ provider: 'google', idToken: { token: t, nonce: 'abc' } })

    // Act
    const ok = await auth.handler(request('/sign-in/social', { body: body(token) }))
    const bad = await auth.handler(request('/sign-in/social', { body: body(forged) }))

    // Assert
    expect(ok.status).toBe(200)
    expect(ok.headers.get('set-cookie')).toContain('authward.session_token=')
    expect(((await bad.json()) as { code: string }).code).toBe('INVALID_ID_TOKEN')
  })

  it('refuses an ID token for a provider without signing keys', async () => {
    // Arrange
    const mock = new MockProvider(routesOf('github'))
    const { auth } = oauthAuth([github({ clientId: 'a', clientSecret: 'b' })], mock)

    // Act
    const response = await auth.handler(
      request('/sign-in/social', { body: { provider: 'github', idToken: { token: 'a.b.c' } } }),
    )

    // Assert
    expect(((await response.json()) as { code: string }).code).toBe('INVALID_ID_TOKEN')
  })
})

describe('Apple form_post callback', () => {
  it('turns the cross-site post into a GET and reads the name Apple sends once', async () => {
    // Arrange
    const mock = new MockProvider(routesOf('apple'))
    const { auth, adapter } = oauthAuth(
      [apple({ clientId: mock.clientId, clientSecret: mock.clientSecret })],
      mock,
    )
    const start = await startSignIn(auth, { provider: 'apple', callbackURL: '/in' })
    expect(new URL(start.data.url).searchParams.get('response_mode')).toBe('form_post')
    const back = await mock.approve(start.data.url, {
      sub: ada.sub,
      email: ada.email,
      emailVerified: true,
    })
    const form = new URLSearchParams(back.searchParams)
    form.set('user', JSON.stringify({ name: { firstName: 'Ada', lastName: 'Lovelace' } }))

    // Act
    const posted = await auth.handler(
      new Request(`${BASE}/api/auth/callback/apple`, {
        method: 'POST',
        headers: { origin: 'https://appleid.apple.com' },
        body: form,
      }),
    )
    const response = await callback(
      auth,
      new URL(posted.headers.get('location') ?? '', BASE),
      start.stateCookie,
    )

    // Assert
    expect(posted.status).toBe(303)
    expect(response.headers.get('location')).toBe('/in')
    expect(adapter.tables.user?.[0]?.name).toBe('Ada Lovelace')
  })
})

describe('error page', () => {
  it('shows a known error with a link to its docs, and escapes everything', async () => {
    // Arrange
    const mock = new MockProvider(routesOf('github'))
    const { auth } = oauthAuth([], mock)

    // Act
    const known = await auth.handler(request('/error?error=state_mismatch'))
    const hostile = await auth.handler(request('/error?error=%3Cscript%3Ealert(1)%3C/script%3E'))

    // Assert
    const html = await known.text()
    expect(known.status).toBe(400)
    expect(known.headers.get('content-type')).toContain('text/html')
    expect(known.headers.get('content-security-policy')).toContain("default-src 'none'")
    expect(known.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(html).toContain(
      'https://authward.buildwithsherbo.com/docs/reference/errors#state-mismatch',
    )
    const other = await hostile.text()
    expect(other).not.toContain('<script>')
    expect(other).toContain('unknown')
  })
})
