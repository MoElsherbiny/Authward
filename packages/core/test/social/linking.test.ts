import { afterEach, describe, expect, it } from 'vitest'
import { clearJwksCache } from '../../src/oauth/id-token'
import type { AuthOptions } from '../../src/options/types'
import { github, google } from '../../src/social-providers'
import { request, sessionCookie, signUp } from '../fixtures/email-auth'
import { MockProvider } from '../fixtures/mock-provider'
import { callback, oauthAuth, signInWith, startSignIn } from '../fixtures/oauth-auth'
import { PROVIDER_CASES } from '../fixtures/provider-cases'

afterEach(() => clearJwksCache())

const googleRoutes = PROVIDER_CASES.find((item) => item.id === 'google')?.routes
const ada = { sub: 'g-1', email: 'ada@example.com', emailVerified: true, name: 'Ada' }

function setup(extra: Partial<AuthOptions> = {}, disableSignUp = false) {
  if (!googleRoutes) throw new Error('no google case')
  const mock = new MockProvider(googleRoutes)
  const provider = google({
    clientId: mock.clientId,
    clientSecret: mock.clientSecret,
    disableSignUp,
  })
  const result = oauthAuth([provider, github({ clientId: 'x', clientSecret: 'y' })], mock, extra)
  const verifyAll = () => {
    for (const user of result.adapter.tables.user ?? []) user.emailVerified = true
  }
  return { mock, verifyAll, ...result }
}

const errorOf = (response: Response) =>
  new URL(response.headers.get('location') ?? '', 'http://x').searchParams.get('error')

async function linkWith(
  auth: ReturnType<typeof setup>['auth'],
  mock: MockProvider,
  cookie: string,
  user = ada,
) {
  const start = await startSignIn(
    auth,
    { link: true, provider: 'google', callbackURL: '/settings' },
    cookie,
  )
  const back = await mock.approve(start.data.url, user)
  return callback(auth, back, `${start.stateCookie}; ${cookie}`)
}

describe('joining an existing user by email', () => {
  it('refuses to join a provider that is not trusted', async () => {
    // Arrange
    const { auth, mock, verifyAll } = setup()
    await signUp(auth)
    verifyAll()

    // Act
    const { response } = await signInWith(auth, mock, ada, { provider: 'google' })

    // Assert
    expect(errorOf(response)).toBe('account_not_linked')
  })

  it('joins a trusted provider when both sides verified the email', async () => {
    // Arrange
    const { auth, mock, adapter, verifyAll } = setup({
      accountLinking: { trustedProviders: ['google'] },
    })
    await signUp(auth)
    verifyAll()

    // Act
    const { response } = await signInWith(auth, mock, ada, { provider: 'google' })

    // Assert
    expect(response.headers.get('location')).toBe('/')
    expect(adapter.tables.user).toHaveLength(1)
    expect(adapter.tables.account?.map((row) => row.providerId)).toEqual(['credential', 'google'])
  })

  it('gives an unverified account to the owner a trusted provider vouches for', async () => {
    // Arrange: someone else signed up with Ada's address first.
    const { auth, mock, adapter } = setup({ accountLinking: { trustedProviders: ['google'] } })
    const squatter = await signUp(auth)

    // Act
    const { response } = await signInWith(auth, mock, ada, { provider: 'google' })
    const old = await auth.handler(request('/get-session', { cookie: squatter.cookie }))

    // Assert
    expect(errorOf(response)).toBeNull()
    expect(await old.json()).toBeNull()
    expect(adapter.tables.account?.map((row) => row.providerId)).toEqual(['google'])
    expect(adapter.tables.user?.[0]?.emailVerified).toBe(true)
  })

  it('still refuses a provider that is not trusted for an unverified account', async () => {
    // Arrange
    const { auth, mock } = setup({ accountLinking: { trustedProviders: [] } })
    await signUp(auth)

    // Act
    const { response } = await signInWith(auth, mock, ada, { provider: 'google' })

    // Assert
    expect(errorOf(response)).toBe('account_not_linked')
  })

  it('refuses a trusted provider when the provider did not verify the email', async () => {
    // Arrange
    const { auth, mock, verifyAll } = setup({ accountLinking: { trustedProviders: ['google'] } })
    await signUp(auth)
    verifyAll()

    // Act
    const { response } = await signInWith(
      auth,
      mock,
      { ...ada, emailVerified: false },
      {
        provider: 'google',
      },
    )

    // Assert
    expect(errorOf(response)).toBe('account_not_linked')
  })

  it('refuses sign-up when the provider turns it off, and a profile with no email', async () => {
    // Arrange
    const { auth, mock } = setup({}, true)

    // Act
    const blocked = await signInWith(auth, mock, ada, { provider: 'google' })
    const { email: _email, ...noEmail } = ada
    const nameless = await signInWith(auth, mock, noEmail, { provider: 'google' })

    // Assert
    expect(errorOf(blocked.response)).toBe('signup_disabled')
    expect(errorOf(nameless.response)).toBe('email_not_found')
  })
})

describe('linking and unlinking', () => {
  it('links, lists and unlinks a provider for a signed-in user', async () => {
    // Arrange
    const { auth, mock } = setup()
    const { cookie } = await signUp(auth)

    // Act
    const linked = await linkWith(auth, mock, cookie)
    const listed = await auth.handler(request('/list-accounts', { cookie }))
    const unlinked = await auth.handler(
      request('/unlink-account', { body: { providerId: 'google' }, cookie }),
    )
    const last = await auth.handler(
      request('/unlink-account', { body: { providerId: 'credential' }, cookie }),
    )

    // Assert
    expect(linked.headers.get('location')).toBe('/settings')
    const accounts = (await listed.json()) as { providerId: string; accountId: string }[]
    expect(accounts.map((row) => row.providerId).sort()).toEqual(['credential', 'google'])
    expect(JSON.stringify(accounts)).not.toContain('accessToken')
    expect(unlinked.status).toBe(200)
    expect(last.status).toBe(400)
    expect(((await last.json()) as { code: string }).code).toBe('LAST_ACCOUNT')
  })

  it('refuses a provider account with another email, or one linked to someone else', async () => {
    // Arrange
    const { auth, mock } = setup()
    const { cookie } = await signUp(auth)
    await signInWith(
      auth,
      mock,
      { ...ada, sub: 'g-2', email: 'bob@example.com' },
      {
        provider: 'google',
      },
    )

    // Act
    const otherEmail = await linkWith(auth, mock, cookie, { ...ada, email: 'eve@example.com' })
    const taken = await linkWith(auth, mock, cookie, { ...ada, sub: 'g-2' })

    // Assert
    expect(errorOf(otherEmail)).toBe('email_does_not_match')
    expect(errorOf(taken)).toBe('account_already_linked')
  })

  it('needs a session to link, and the same session at the callback', async () => {
    // Arrange
    const { auth, mock } = setup()
    const { cookie } = await signUp(auth)
    const other = await signUp(auth, 'bob@example.com')
    const start = await startSignIn(auth, { link: true, provider: 'google' }, cookie)
    const back = await mock.approve(start.data.url, ada)

    // Act
    const anonymous = await startSignIn(auth, { link: true, provider: 'google' })
    const swapped = await callback(auth, back, `${start.stateCookie}; ${other.cookie}`)

    // Assert
    expect(anonymous.response.status).toBe(401)
    expect(errorOf(swapped)).toBe('unauthorized')
  })

  it('refuses linking when account linking is off', async () => {
    // Arrange
    const { auth } = setup({ accountLinking: { enabled: false } })
    const { cookie } = await signUp(auth)

    // Act
    const { response, data } = await startSignIn(auth, { link: true, provider: 'google' }, cookie)

    // Assert
    expect(response.status).toBe(404)
    expect(data.code).toBe('FEATURE_DISABLED')
  })

  it('reports an unknown account when unlinking', async () => {
    // Arrange
    const { auth } = setup()
    const { response } = await signUp(auth)
    const cookie = sessionCookie(response)

    // Act
    const missing = await auth.handler(
      request('/unlink-account', { body: { providerId: 'github' }, cookie }),
    )

    // Assert
    expect(((await missing.json()) as { code: string }).code).toBe('ACCOUNT_NOT_FOUND')
  })
})
