import { afterEach, describe, expect, it } from 'vitest'
import { clearJwksCache } from '../../src/oauth/id-token'
import { linkedin } from '../../src/social-providers'
import { MockProvider, type MockUser } from '../fixtures/mock-provider'
import { callback, oauthAuth, signInWith, startSignIn } from '../fixtures/oauth-auth'
import { EXTRA_CLAIMS, PROVIDER_CASES } from '../fixtures/provider-cases'

afterEach(() => clearJwksCache())

const userFor = (id: string): MockUser => ({
  sub: '4242',
  email: 'ada@example.com',
  emailVerified: true,
  name: 'Ada Lovelace',
  extraClaims: EXTRA_CLAIMS[id] ?? {},
})
const WITH_EMAIL = PROVIDER_CASES.filter((item) => item.sharesEmail !== false)
const WITHOUT_EMAIL = PROVIDER_CASES.filter((item) => item.sharesEmail === false)
const NONCE_ONLY = PROVIDER_CASES.filter((item) => item.routes.pkce === false && item.routes.jwks)

describe.each(WITH_EMAIL)('sign in with $id', (item) => {
  const user = userFor(item.id)

  it('creates the user, links the account and starts a session', async () => {
    // Arrange
    const mock = new MockProvider(item.routes)
    const { auth, adapter } = oauthAuth([item.make(mock.clientId, mock.clientSecret)], mock)

    // Act
    const { start, response, location } = await signInWith(auth, mock, user, {
      provider: item.id,
      callbackURL: '/dashboard',
    })

    // Assert
    expect(start.response.status).toBe(200)
    expect(start.data.redirect).toBe(true)
    expect(response.status).toBe(302)
    expect(location).toBe('/dashboard')
    expect(response.headers.get('set-cookie')).toContain('authward.session_token=')
    const account = adapter.tables.account?.[0]
    expect(account).toMatchObject({ providerId: item.id, accountId: '4242' })
    expect(account?.accessToken).not.toMatch(/^at-/)
    const created = adapter.tables.user?.[0]
    expect(created).toMatchObject({ email: 'ada@example.com', name: 'Ada Lovelace' })
    expect(created?.emailVerified).toBe(item.verifiesEmail)
  })

  it('signs the same person in again without a second user', async () => {
    // Arrange
    const mock = new MockProvider(item.routes)
    const { auth, adapter } = oauthAuth([item.make(mock.clientId, mock.clientSecret)], mock)
    await signInWith(auth, mock, user, { provider: item.id })

    // Act
    const { response } = await signInWith(auth, mock, user, { provider: item.id })

    // Assert
    expect(response.status).toBe(302)
    expect(adapter.tables.user).toHaveLength(1)
    expect(adapter.tables.account).toHaveLength(1)
  })
})

describe.each(WITHOUT_EMAIL)('sign in with $id, which shares no email', (item) => {
  it('creates no user and says the email is missing', async () => {
    // Arrange
    const mock = new MockProvider(item.routes)
    const { auth, adapter } = oauthAuth([item.make(mock.clientId, mock.clientSecret)], mock)

    // Act
    const { response, location } = await signInWith(auth, mock, userFor(item.id), {
      provider: item.id,
    })

    // Assert
    expect(location).toContain('error=email_not_found')
    expect(response.headers.get('set-cookie') ?? '').not.toContain('session_token=ey')
    expect(adapter.tables.user ?? []).toHaveLength(0)
    expect(adapter.tables.account ?? []).toHaveLength(0)
  })
})

describe.each(NONCE_ONLY)('sign in with $id, which has a nonce but no PKCE', (item) => {
  it('refuses an ID token with another nonce', async () => {
    // Arrange
    const mock = new MockProvider(item.routes)
    const { auth, adapter } = oauthAuth([item.make(mock.clientId, mock.clientSecret)], mock)
    mock.tamper = (claims) => ({ ...claims, nonce: 'someone-elses' })

    // Act
    const { start, location } = await signInWith(auth, mock, userFor(item.id), {
      provider: item.id,
    })

    // Assert
    expect(new URL(start.data.url).searchParams.get('nonce')).toMatch(/^[\w-]{20,}$/)
    expect(location).toContain('error=invalid_id_token')
    expect(adapter.tables.user ?? []).toHaveLength(0)
  })
})

describe.each(PROVIDER_CASES)('the $id flow', (item) => {
  const user = userFor(item.id)

  it('rejects a callback whose state is not ours', async () => {
    // Arrange
    const mock = new MockProvider(item.routes)
    const { auth, adapter } = oauthAuth([item.make(mock.clientId, mock.clientSecret)], mock)
    const start = await startSignIn(auth, { provider: item.id })
    const back = await mock.approve(start.data.url, user)
    back.searchParams.set('state', 'forged-state-forged-state')

    // Act
    const response = await callback(auth, back, start.stateCookie)

    // Assert
    expect(response.headers.get('location')).toContain('error=state_mismatch')
    expect(mock.requests).toHaveLength(0)
    expect(adapter.tables.user ?? []).toHaveLength(0)
  })

  it('rejects a reused code', async () => {
    // Arrange
    const mock = new MockProvider(item.routes)
    const { auth } = oauthAuth([item.make(mock.clientId, mock.clientSecret)], mock)
    const first = await signInWith(auth, mock, user, { provider: item.id })

    // Act
    const replay = await callback(auth, first.back, first.start.stateCookie)

    // Assert
    expect(replay.status).toBe(302)
    expect(replay.headers.get('location')).toContain('error=')
    expect(replay.headers.get('set-cookie') ?? '').not.toContain('session_token=ey')
  })

  it('sends a state, and PKCE S256 unless the provider rules it out, on the authorization URL', async () => {
    // Arrange
    const mock = new MockProvider(item.routes)
    const { auth } = oauthAuth([item.make(mock.clientId, mock.clientSecret)], mock)

    // Act
    const { data } = await startSignIn(auth, { provider: item.id })

    // Assert
    const url = new URL(data.url)
    expect(`${url.origin}${url.pathname}`).toBe(item.routes.authorization)
    const pkce = item.routes.pkce !== false
    expect(url.searchParams.get('code_challenge_method')).toBe(pkce ? 'S256' : null)
    expect(url.searchParams.has('code_challenge')).toBe(pkce)
    expect(url.searchParams.get('state')).toMatch(/^[\w-]{20,}$/)
    expect(url.searchParams.get('redirect_uri')).toBe(
      `http://app.test/api/auth/callback/${item.id}`,
    )
  })
})

describe('LinkedIn with pkce: false', () => {
  const setUp = () => {
    const routes = PROVIDER_CASES.find((item) => item.id === 'linkedin')?.routes
    if (!routes) throw new Error('no LinkedIn case')
    const mock = new MockProvider({ ...routes, pkce: false })
    const { clientId, clientSecret } = mock
    return { mock, ...oauthAuth([linkedin({ clientId, clientSecret, pkce: false })], mock) }
  }

  it('signs in without a challenge or a verifier', async () => {
    // Arrange
    const { mock, auth, adapter } = setUp()

    // Act
    const { start } = await signInWith(auth, mock, userFor('linkedin'), { provider: 'linkedin' })

    // Assert
    const params = new URL(start.data.url).searchParams
    expect(params.has('code_challenge')).toBe(false)
    expect(params.has('code_challenge_method')).toBe(false)
    expect(mock.requests[0]?.body?.get('code')).toBe('code-1')
    expect(mock.requests[0]?.body?.has('code_verifier')).toBe(false)
    expect(adapter.tables.user).toHaveLength(1)
  })

  it('still refuses a callback whose state is not ours', async () => {
    // Arrange
    const { mock, auth } = setUp()
    const start = await startSignIn(auth, { provider: 'linkedin' })
    const back = await mock.approve(start.data.url, userFor('linkedin'))
    back.searchParams.set('state', 'forged-state-forged-state')

    // Act
    const response = await callback(auth, back, start.stateCookie)

    // Assert
    expect(response.headers.get('location')).toContain('error=state_mismatch')
    expect(mock.requests).toHaveLength(0)
  })
})
