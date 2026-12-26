import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearJwksCache } from '../../src/oauth/id-token'
import type { AuthPlugin } from '../../src/plugins/types'
import { request } from '../fixtures/email-auth'
import { ada, by, signedIn } from '../fixtures/google-user'
import { callback, signInWith, startSignIn } from '../fixtures/oauth-auth'

afterEach(clearJwksCache)

const grace = { sub: '9', email: 'grace@example.com', emailVerified: true, name: 'Grace' }
const toApp = { ...by, callbackURL: '/home' }

describe('a provider callback that must not sign anyone in', () => {
  it('asks for the second check a plugin wants, and starts no session', async () => {
    // Arrange
    let strict = false
    const gate: AuthPlugin = {
      id: 'gate',
      signIn: {
        assess: () => (strict ? { action: 'challenge' } : undefined),
        challengeMethods: () => ['code'],
      },
    }
    const app = await signedIn({}, { plugins: [gate] })
    const sessions = app.adapter.tables.session?.length
    strict = true

    // Act
    const { location } = await signInWith(app.auth, app.mock, ada, toApp)

    // Assert
    expect(location).toMatch(/^\/home\?.*challenge=code/)
    expect(app.adapter.tables.session).toHaveLength(sessions ?? 0)
  })

  it('makes no user and no account when a hook cancels the sign-up', async () => {
    // Arrange
    const before = (user: Record<string, unknown>) => (user.email === grace.email ? false : user)
    const app = await signedIn({}, { databaseHooks: { user: { create: { before } } } })

    // Act
    const { location } = await signInWith(app.auth, app.mock, grace, toApp)

    // Assert
    expect(location).toBe('/home?error=forbidden')
    expect(app.adapter.tables.user).toHaveLength(1)
    expect(app.adapter.tables.account).toHaveLength(1)
  })

  it('refuses an account whose user is gone instead of making a new one', async () => {
    // Arrange
    const app = await signedIn()
    app.adapter.tables.user?.splice(0)

    // Act
    const { location } = await signInWith(app.auth, app.mock, ada, toApp)

    // Assert
    expect(location).toBe('/home?error=account_not_found')
    expect(app.adapter.tables.user).toHaveLength(0)
  })

  it('refuses a profile without an id', async () => {
    // Arrange
    const app = await signedIn()
    const provider = (await app.auth.$context).resolved.socialProviders.get('google')
    if (!provider) throw new Error('no provider')
    vi.spyOn(provider, 'getProfile').mockResolvedValue({
      id: '',
      email: ada.email,
      emailVerified: true,
      name: undefined,
      image: undefined,
      raw: {},
    })

    // Act
    const { location } = await signInWith(app.auth, app.mock, ada, toApp)

    // Assert
    expect(location).toBe('/home?error=user_info_failed')
  })

  it('answers a plain 500 when something unexpected breaks', async () => {
    // Arrange
    const app = await signedIn()
    const start = await startSignIn(app.auth, toApp)
    const back = await app.mock.approve(start.data.url, ada)
    vi.spyOn(app.adapter, 'findOne').mockRejectedValue(new Error('db password is hunter2'))

    // Act
    const response = await callback(app.auth, back, start.stateCookie)

    // Assert
    expect(response.status).toBe(500)
    expect(await response.text()).not.toContain('hunter2')
  })
})

describe('ending access at the provider', () => {
  async function unlink(change: (app: Awaited<ReturnType<typeof signedIn>>) => void) {
    const app = await signedIn()
    app.adapter.tables.account?.push({
      id: 'pw',
      userId: app.account().userId,
      providerId: 'credential',
    })
    change(app)
    const response = await app.auth.handler(
      request('/unlink-account', { cookie: app.cookie, body: { providerId: 'google' } }),
    )
    const revoked = app.mock.requests.filter((r) => r.url.endsWith('/revoke'))
    const left = app.adapter.tables.account?.map((row) => row.providerId)
    return { status: response.status, revoked, left }
  }

  it('sends the access token when no refresh token is stored', async () => {
    // Act
    const { revoked } = await unlink((app) => Object.assign(app.account(), { refreshToken: null }))

    // Assert
    expect(revoked).toHaveLength(1)
    expect(revoked[0]?.body?.get('token')).toMatch(/^at-/)
    expect(revoked[0]?.body?.get('token_type_hint')).toBe('access_token')
  })

  it('asks for nothing when no token is stored, and still unlinks', async () => {
    // Act
    const { status, revoked, left } = await unlink((app) =>
      Object.assign(app.account(), { refreshToken: null, accessToken: null }),
    )

    // Assert
    expect(status).toBe(200)
    expect(revoked).toHaveLength(0)
    expect(left).toEqual(['credential'])
  })
})
