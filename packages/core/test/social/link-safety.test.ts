import { afterEach, describe, expect, it } from 'vitest'
import { coreEndpoints } from '../../src/endpoints/core-endpoints'
import { clearJwksCache } from '../../src/oauth/id-token'
import { request } from '../fixtures/email-auth'
import { ada, by, signedIn } from '../fixtures/google-user'
import { callback, startSignIn } from '../fixtures/oauth-auth'

afterEach(clearJwksCache)

describe('linking', () => {
  async function link(user: typeof ada, age = 0) {
    const notices: unknown[] = []
    const app = await signedIn(
      {},
      {
        emailAndPassword: {
          enabled: true,
          sendSecurityNotice: ({ event, providerId }) => void notices.push({ event, providerId }),
        },
      },
    )
    if (app.adapter.tables.account) app.adapter.tables.account.length = 0
    const session = app.adapter.tables.session?.[0]
    if (session) session.createdAt = new Date(Date.now() - age)
    const start = await startSignIn(app.auth, { ...by, link: true, callbackURL: '/x' }, app.cookie)
    if (!start.data.url) return { ...app, notices, code: start.data.code, location: null }
    const back = await app.mock.approve(start.data.url, user)
    const response = await callback(app.auth, back, `${app.cookie}; ${start.stateCookie}`)
    return { ...app, notices, code: undefined, location: response.headers.get('location') }
  }

  it('refuses a matching email the provider did not check', async () => {
    // Act
    const { location, adapter } = await link({ ...ada, sub: 'evil', emailVerified: false })

    // Assert
    expect(location).toBe('/x?error=email_does_not_match')
    expect(adapter.tables.account).toHaveLength(0)
  })

  it('needs a fresh session, since a linked provider is a lasting way in', async () => {
    // Act
    const { code } = await link(ada, 3_600_000)

    // Assert
    expect(code).toBe('SESSION_NOT_FRESH')
  })

  it('tells the user, and tells them again when it is unlinked', async () => {
    // Arrange
    const app = await link({ ...ada, sub: '8' })
    const { cookie } = app
    app.adapter.tables.account?.push({
      id: 'pw',
      userId: app.account().userId,
      providerId: 'credential',
    })

    // Act
    const response = await app.auth.handler(
      request('/unlink-account', { cookie, body: { providerId: 'google' } }),
    )

    // Assert
    expect(response.status).toBe(200)
    expect(coreEndpoints.unlinkAccount.config.stepUp).toBe(true)
    expect(app.notices).toEqual([
      { event: 'account-linked', providerId: 'google' },
      { event: 'account-unlinked', providerId: 'google' },
    ])
    const revoked = app.mock.requests.find((r) => r.url === 'https://oauth2.googleapis.com/revoke')
    expect(revoked?.body?.get('token')).toBe('rt-8')
  })

  it('ends the grant at the provider when the user is deleted, and never fails over it', async () => {
    // Arrange
    const app = await signedIn({}, { user: { deleteUser: { enabled: true } } })

    // Act
    const response = await app.auth.handler(
      request('/delete-user', { cookie: app.cookie, body: {} }),
    )

    // Assert
    expect(response.status).toBe(200)
    expect(app.adapter.tables.user).toHaveLength(0)
    expect(app.mock.requests.some((r) => r.url.endsWith('/revoke'))).toBe(true)
  })
})
