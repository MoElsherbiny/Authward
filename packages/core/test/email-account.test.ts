import { afterEach, describe, expect, it, vi } from 'vitest'
import { confirmLink, emailAuth, openLink, PASSWORD, request, signUp } from './fixtures/email-auth'

afterEach(() => {
  vi.useRealTimers()
})

const getSession = async (auth: ReturnType<typeof emailAuth>['auth'], cookie: string) =>
  (await auth.handler(request('/get-session', { cookie }))).json()

describe('email verification', () => {
  it('verifies the email once and redirects to the callback', async () => {
    // Arrange
    const { auth, adapter, outbox } = emailAuth({
      emailAndPassword: { enabled: true, requireEmailVerification: true },
    })
    const signedUp = await auth.handler(
      request('/sign-up/email', {
        body: { name: 'Ada', email: 'ada@b.co', password: PASSWORD, callbackURL: '/welcome' },
      }),
    )
    const cookie = signedUp.headers.getSetCookie()[0]?.split(';')[0] ?? ''
    const url = outbox.verification[0]?.url

    // Act
    const first = await auth.handler(openLink(url, cookie))
    const second = await auth.handler(openLink(url, cookie))

    // Assert
    expect(first.headers.get('location')).toBe('/welcome')
    expect(second.headers.get('location')).toBe('/welcome?error=INVALID_TOKEN')
    expect(adapter.tables.user?.[0]?.emailVerified).toBe(true)
  })

  it('signs the user in after verifying when asked to', async () => {
    // Arrange
    const { auth, outbox } = emailAuth({
      emailAndPassword: { enabled: true, requireEmailVerification: true },
      emailVerification: { autoSignInAfterVerification: true },
    })
    await auth.handler(
      request('/sign-up/email', { body: { name: 'Ada', email: 'ada@b.co', password: PASSWORD } }),
    )

    // Act
    const response = await auth.handler(confirmLink(outbox.verification[0]?.url))

    // Assert
    expect(await response.json()).toEqual({ status: true })
    expect(response.headers.getSetCookie().join()).toContain('authward.session_token=')
  })

  it('resends a link only to an unverified user, with the same answer', async () => {
    // Arrange
    const { auth, outbox } = emailAuth()
    await signUp(auth)
    const resend = (email: string) =>
      auth.handler(request('/send-verification-email', { body: { email } }))

    // Act
    const known = await resend('ada@example.com')
    const unknown = await resend('nobody@example.com')

    // Assert
    expect(await unknown.json()).toEqual(await known.json())
    expect(outbox.verification).toHaveLength(1)
  })

  it('answers INVALID_TOKEN without a callback URL', async () => {
    // Arrange
    const { auth } = emailAuth()

    // Act
    const response = await auth.handler(request('/verify-email?token=nope'))

    // Assert
    expect(response.status).toBe(400)
  })
})

describe('change email', () => {
  it('waits for the new address to be verified, then switches', async () => {
    // Arrange
    const { auth, adapter, outbox } = emailAuth()
    const { cookie } = await signUp(auth)

    // Act
    await auth.handler(request('/change-email', { cookie, body: { newEmail: 'new@b.co' } }))
    const before = adapter.tables.user?.[0]?.email
    const link = outbox.verification.at(-1)
    await auth.handler(openLink(link?.url, cookie))

    // Assert
    expect(before).toBe('ada@example.com')
    expect(link?.user.email).toBe('new@b.co')
    expect(adapter.tables.user?.[0]).toMatchObject({ email: 'new@b.co', emailVerified: true })
    expect(outbox.notices.map((n) => n.event)).toEqual(['email-change-requested', 'email-changed'])
  })

  it('switches at once when no verification email is set up', async () => {
    // Arrange
    const { auth, adapter } = emailAuth({ emailVerification: { sendVerificationEmail: undefined } })
    const { cookie } = await signUp(auth)

    // Act
    await auth.handler(request('/change-email', { cookie, body: { newEmail: 'new@b.co' } }))

    // Assert
    expect(adapter.tables.user?.[0]).toMatchObject({ email: 'new@b.co', emailVerified: false })
  })

  it('gives the same answer for a taken email and changes nothing', async () => {
    // Arrange
    const { auth, adapter } = emailAuth({ emailVerification: { sendVerificationEmail: undefined } })
    const { cookie } = await signUp(auth)
    await signUp(auth, 'taken@b.co')

    // Act
    const response = await auth.handler(
      request('/change-email', { cookie, body: { newEmail: 'taken@b.co' } }),
    )

    // Assert
    expect(await response.json()).toEqual({ status: true })
    expect(adapter.tables.user?.[0]?.email).toBe('ada@example.com')
  })

  it('needs the password once the session is no longer fresh', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth } = emailAuth()
    const { cookie } = await signUp(auth)
    vi.setSystemTime(Date.now() + 2 * 86_400_000)
    const change = (body: Record<string, string>) =>
      auth.handler(request('/change-email', { cookie, body: { newEmail: 'new@b.co', ...body } }))

    // Act
    const stale = await change({})
    const wrong = await change({ password: 'not my password' })
    const right = await change({ password: PASSWORD })

    // Assert
    expect((await stale.json()).code).toBe('SESSION_NOT_FRESH')
    expect((await wrong.json()).code).toBe('INVALID_PASSWORD')
    expect(right.status).toBe(200)
  })
})

describe('delete user', () => {
  it('deletes the user, accounts and sessions, and runs the hooks', async () => {
    // Arrange
    const deleted: string[] = []
    const { auth, adapter } = emailAuth({
      user: {
        deleteUser: {
          enabled: true,
          beforeDelete: (user) => void deleted.push(`before:${user.email}`),
          afterDelete: (user) => void deleted.push(`after:${user.email}`),
        },
      },
    })
    const { cookie } = await signUp(auth)

    // Act
    const response = await auth.handler(request('/delete-user', { cookie, body: {} }))

    // Assert
    expect(response.status).toBe(200)
    expect(adapter.tables.user).toHaveLength(0)
    expect(adapter.tables.account).toHaveLength(0)
    expect(await getSession(auth, cookie)).toBeNull()
    expect(deleted).toEqual(['before:ada@example.com', 'after:ada@example.com'])
  })

  it('emails a confirmation link when set up, and deletes on the link', async () => {
    // Arrange
    const links: string[] = []
    const { auth, adapter } = emailAuth({
      user: {
        deleteUser: {
          enabled: true,
          sendDeleteAccountVerification: (data) => void links.push(data.url),
        },
      },
    })
    const { cookie } = await signUp(auth)

    // Act
    await auth.handler(request('/delete-user', { cookie, body: { callbackURL: '/bye' } }))
    const kept = adapter.tables.user?.length
    const response = await auth.handler(openLink(links[0], cookie))
    const again = await auth.handler(openLink(links[0], cookie))

    // Assert
    expect(kept).toBe(1)
    expect(response.headers.get('location')).toBe('/bye')
    expect(again.headers.get('location')).toBe('/bye?error=INVALID_TOKEN')
    expect(adapter.tables.user).toHaveLength(0)
  })

  it('answers FEATURE_DISABLED when deleting is off', async () => {
    // Arrange
    const { auth } = emailAuth({ user: { deleteUser: { enabled: false } } })
    const { cookie } = await signUp(auth)

    // Act
    const response = await auth.handler(request('/delete-user', { cookie, body: {} }))

    // Assert
    expect(response.status).toBe(404)
  })
})

describe('email callbacks', () => {
  it('logs a failing callback and still answers', async () => {
    // Arrange
    const errors: string[] = []
    const { auth } = emailAuth({
      emailAndPassword: {
        enabled: true,
        sendResetPassword: () => {
          throw new Error('mail server down')
        },
      },
      logger: { level: 'error', log: (_level, message) => void errors.push(message) },
    })
    await signUp(auth)

    // Act
    const response = await auth.handler(
      request('/request-password-reset', { body: { email: 'ada@example.com' } }),
    )

    // Assert
    expect(response.status).toBe(200)
    expect(errors).toContain('The sendResetPassword callback failed.')
  })
})
