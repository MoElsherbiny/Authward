import { afterEach, describe, expect, it, vi } from 'vitest'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

const NEW_PASSWORD = 'a brand new passphrase'

afterEach(() => {
  vi.useRealTimers()
})

async function requestReset(auth: ReturnType<typeof emailAuth>['auth'], email: string) {
  return auth.handler(
    request('/request-password-reset', { body: { email, redirectTo: '/new-password' } }),
  )
}

describe('password reset', () => {
  it('emails a link that opens the app form with the token', async () => {
    // Arrange
    const { auth, outbox } = emailAuth()
    await signUp(auth)

    // Act
    await requestReset(auth, 'ada@example.com')
    const link = outbox.reset[0]
    const response = await auth.handler(new Request(link?.url ?? ''))

    // Assert
    expect(link?.url).toContain('/api/auth/reset-password/')
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(`/new-password?token=${link?.token}`)
  })

  it('answers the same for an unknown email and sends nothing', async () => {
    // Arrange
    const { auth, outbox } = emailAuth()
    await signUp(auth)

    // Act
    const known = await requestReset(auth, 'ada@example.com')
    const unknown = await requestReset(auth, 'nobody@example.com')

    // Assert
    expect(await unknown.json()).toEqual(await known.json())
    expect(outbox.reset).toHaveLength(1)
  })

  it('proves the email, and removes what someone else added to an unverified account', async () => {
    // Arrange
    const { auth, adapter, outbox } = emailAuth()
    await signUp(auth)
    const context = await auth.$context
    const userId = String(adapter.tables.user?.[0]?.id)
    const linked = { userId, providerId: 'github', accountId: 'someone-else' }
    await context.store.create('account', linked)
    await requestReset(auth, 'ada@example.com')

    // Act
    const reset = await auth.handler(
      request('/reset-password', {
        body: { token: outbox.reset[0]?.token, newPassword: NEW_PASSWORD },
      }),
    )
    const signIn = await auth.handler(
      request('/sign-in/email', { body: { email: 'ada@example.com', password: NEW_PASSWORD } }),
    )

    // Assert
    expect([reset.status, signIn.status]).toEqual([200, 200])
    expect(adapter.tables.user?.[0]?.emailVerified).toBe(true)
    expect(adapter.tables.account?.map((row) => row.providerId)).toEqual(['credential'])
  })

  it('sets the password once, ends every session and sends a notice', async () => {
    // Arrange
    const { auth, outbox } = emailAuth()
    const { cookie } = await signUp(auth)
    await requestReset(auth, 'ada@example.com')
    const token = outbox.reset[0]?.token
    const reset = () =>
      auth.handler(request('/reset-password', { body: { token, newPassword: NEW_PASSWORD } }))

    // Act
    const first = await reset()
    const second = await reset()
    const session = await (await auth.handler(request('/get-session', { cookie }))).json()
    const signIn = await auth.handler(
      request('/sign-in/email', { body: { email: 'ada@example.com', password: NEW_PASSWORD } }),
    )

    // Assert
    expect(first.status).toBe(200)
    expect((await second.json()).code).toBe('INVALID_TOKEN')
    expect(session).toBeNull()
    expect(signIn.status).toBe(200)
    expect(outbox.notices.map((notice) => notice.event)).toEqual(['password-reset'])
  })

  it('refuses an expired token', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth, outbox } = emailAuth()
    await signUp(auth)
    await requestReset(auth, 'ada@example.com')
    vi.setSystemTime(Date.now() + 31 * 60_000)

    // Act
    const response = await auth.handler(
      request('/reset-password', {
        body: { token: outbox.reset[0]?.token, newPassword: NEW_PASSWORD },
      }),
    )

    // Assert
    expect((await response.json()).code).toBe('INVALID_TOKEN')
  })

  it('sends a bad link back to the app with an error', async () => {
    // Arrange
    const { auth } = emailAuth()

    // Act
    const response = await auth.handler(request('/reset-password/nope?callbackURL=%2Fnew-password'))

    // Assert
    expect(response.headers.get('location')).toBe('/new-password?error=INVALID_TOKEN')
  })

  it('refuses a callback URL on another site', async () => {
    // Arrange
    const { auth } = emailAuth()

    // Act
    const response = await auth.handler(
      request('/request-password-reset', {
        body: { email: 'ada@example.com', redirectTo: 'https://evil.example/steal' },
      }),
    )

    // Assert
    expect((await response.json()).code).toBe('INVALID_CALLBACK_URL')
  })

  it('answers FEATURE_DISABLED without a sendResetPassword callback', async () => {
    // Arrange
    const { auth } = emailAuth({
      emailAndPassword: { enabled: true, sendResetPassword: undefined },
    })

    // Act
    const response = await requestReset(auth, 'ada@example.com')

    // Assert
    expect((await response.json()).code).toBe('FEATURE_DISABLED')
  })
})

describe('change password', () => {
  it('changes the password and gives this device a new session token', async () => {
    // Arrange
    const { auth, outbox } = emailAuth()
    const { cookie } = await signUp(auth)

    // Act
    const response = await auth.handler(
      request('/change-password', {
        cookie,
        body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      }),
    )
    const old = await (await auth.handler(request('/get-session', { cookie }))).json()

    // Assert
    expect(response.status).toBe(200)
    expect(response.headers.getSetCookie().join()).toContain('authward.session_token=')
    expect(old).toBeNull()
    expect(outbox.notices[0]?.event).toBe('password-changed')
  })

  it('refuses a wrong current password', async () => {
    // Arrange
    const { auth } = emailAuth()
    const { cookie } = await signUp(auth)

    // Act
    const response = await auth.handler(
      request('/change-password', {
        cookie,
        body: { currentPassword: 'not my password', newPassword: NEW_PASSWORD },
      }),
    )

    // Assert
    expect((await response.json()).code).toBe('INVALID_PASSWORD')
  })

  it('refuses a recent password when history is on', async () => {
    // Arrange
    const { auth } = emailAuth({ emailAndPassword: { enabled: true, passwordHistory: 3 } })
    const { cookie } = await signUp(auth)

    // Act
    const response = await auth.handler(
      request('/change-password', {
        cookie,
        body: { currentPassword: PASSWORD, newPassword: PASSWORD },
      }),
    )

    // Assert
    expect((await response.json()).code).toBe('PASSWORD_REUSED')
  })

  it('signs out other devices when asked', async () => {
    // Arrange
    const { auth } = emailAuth()
    const { cookie } = await signUp(auth)
    const other = await auth.handler(
      request('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } }),
    )
    const otherCookie = other.headers.getSetCookie()[0]?.split(';')[0] ?? ''

    // Act
    await auth.handler(
      request('/change-password', {
        cookie,
        body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, revokeOtherSessions: true },
      }),
    )
    const session = await (
      await auth.handler(request('/get-session', { cookie: otherCookie }))
    ).json()

    // Assert
    expect(session).toBeNull()
  })
})
