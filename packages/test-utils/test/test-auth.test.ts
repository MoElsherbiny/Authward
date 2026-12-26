import { type AuthOptions, createAuth } from '@authward/core'
import { describe, expect, it, vi } from 'vitest'
import { createInbox, createTestAuth, plainTextHasher, testHelpers } from '../src/app'
import { cookiePair } from '../src/app/test-helpers'
import { tableAdapter } from './fixtures/table-adapter'

const BASE = 'http://localhost:3000'
const EMAIL = 'ada@example.com'
const PASSWORD = 'a long enough passphrase'

const post = (path: string, body: unknown, headers = new Headers({ origin: BASE })): Request => {
  headers.set('content-type', 'application/json')
  return new Request(`${BASE}/api/auth${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}

describe('createTestAuth', () => {
  it('signs up at once, sends the verification email to the inbox and sets no limits', async () => {
    // Arrange
    const { auth, inbox } = createTestAuth({
      database: tableAdapter(),
      emailVerification: { sendOnSignUp: true },
    })
    await auth.handler(post('/sign-up/email', { email: EMAIL, password: PASSWORD, name: 'Ada' }))

    // Act
    const wrong = { email: EMAIL, password: 'not the passphrase' }
    const statuses: number[] = []
    for (let i = 0; i < 4; i += 1)
      statuses.push((await auth.handler(post('/sign-in/email', wrong))).status)

    // Assert
    await expect.poll(() => inbox.all(EMAIL)).toHaveLength(1)
    expect(inbox.last('verify-email', EMAIL).url).toContain(BASE)
    expect(statuses).toEqual([401, 401, 401, 401])
  })

  it('sends the emails about deleting an account and changing its address to the inbox', async () => {
    // Arrange
    const { auth, inbox, signInAs } = createTestAuth({
      database: tableAdapter(),
      user: { deleteUser: { enabled: true }, changeEmail: { enabled: true } },
    })
    const { headers } = await signInAs({ email: EMAIL, password: PASSWORD })

    // Act
    const change = { newEmail: 'new@example.com', password: PASSWORD }
    const changed = await auth.handler(post('/change-email', change, new Headers(headers)))
    const deleted = await auth.handler(
      post('/delete-user', { password: PASSWORD }, new Headers(headers)),
    )

    // Assert
    expect([changed.status, deleted.status]).toEqual([200, 200])
    await expect.poll(() => inbox.all().map(({ kind }) => kind)).toContain('change-email')
    await expect.poll(() => inbox.all().map(({ kind }) => kind)).toContain('delete-account')
    expect(inbox.last('delete-account').to).toBe(EMAIL)
  })

  it('leaves account changes off unless the app turns them on', async () => {
    // Arrange
    const { auth, signInAs } = createTestAuth({ database: tableAdapter() })
    const { headers } = await signInAs({ password: PASSWORD })

    // Act
    const response = await auth.handler(
      post('/delete-user', { password: PASSWORD }, new Headers(headers)),
    )

    // Assert
    expect(response.ok).toBe(false)
  })

  it('lets the options of the app win over every default', async () => {
    // Arrange
    const inbox = createInbox()
    const sendResetPassword = vi.fn(async () => {})
    const given = createTestAuth({
      database: tableAdapter(),
      baseURL: 'https://app.example.com',
      inbox,
      emailAndPassword: { enabled: true, sendResetPassword },
    })
    await given.createUser({ email: EMAIL })

    // Act
    await given.auth.api.requestPasswordReset({ body: { email: EMAIL } })
    const { cookies } = await given.signInAs()

    // Assert
    await expect.poll(() => sendResetPassword.mock.calls).toHaveLength(1)
    expect(given.inbox).toBe(inbox)
    expect(inbox.all()).toEqual([])
    expect(cookies[0]).toMatchObject({ domain: 'app.example.com', secure: true })
  })
})

describe('testHelpers', () => {
  const makeAuth = (options: Partial<AuthOptions> = {}) =>
    createAuth({
      secret: crypto.randomUUID() + crypto.randomUUID(),
      baseURL: BASE,
      database: tableAdapter(),
      emailAndPassword: { enabled: true, password: plainTextHasher },
      ...options,
    })

  it('makes a user who can sign in with the form', async () => {
    // Arrange
    const auth = makeAuth()
    const { createUser } = testHelpers(auth)

    // Act
    const user = await createUser({ email: EMAIL, name: 'Ada', password: PASSWORD })
    const right = await auth.handler(post('/sign-in/email', { email: EMAIL, password: PASSWORD }))
    const wrong = await auth.handler(post('/sign-in/email', { email: EMAIL, password: 'guess' }))

    // Assert
    expect(user).toMatchObject({ email: EMAIL, name: 'Ada', emailVerified: true })
    expect(user).not.toHaveProperty('password')
    expect([right.status, wrong.status]).toEqual([200, 401])
  })

  it('signs in a new user, a user object or an id', async () => {
    // Arrange
    const auth = makeAuth()
    const { createUser, signInAs } = testHelpers(auth)
    const user = await createUser()

    // Act
    const signedIn = [await signInAs(), await signInAs(user), await signInAs(user.id)]
    const sessions = await Promise.all(
      signedIn.map(({ headers }) => auth.api.getSession({ headers })),
    )

    // Assert
    expect(sessions.map((session) => session?.user.id)).toEqual(
      signedIn.map((entry) => entry.user.id),
    )
    expect(signedIn.map((entry) => entry.user.id === user.id)).toEqual([false, true, true])
    await expect(signInAs('nobody')).rejects.toThrow('There is no user with the id "nobody".')
  })

  it('gives browser cookies the domain and SameSite of the app', async () => {
    // Arrange
    const auth = makeAuth({
      baseURL: 'https://app.example.com',
      advanced: {
        cookies: { sameSite: 'strict' },
        crossSubDomainCookies: { enabled: true, domain: 'example.com' },
      },
    })

    // Act
    const { cookies, cookie, session } = await testHelpers(auth).signInAs()

    // Assert
    expect(cookies[0]).toMatchObject({
      domain: 'example.com',
      path: '/',
      sameSite: 'Strict',
      httpOnly: true,
      secure: true,
      expires: Math.floor(session.expiresAt.getTime() / 1000),
    })
    expect(cookie).toContain(`${cookies[0]?.name}=${cookies[0]?.value}`)
  })

  it('says so when a database hook refuses the user', async () => {
    // Arrange
    const auth = makeAuth({
      databaseHooks: { user: { create: { before: () => false } } },
    })

    // Act and Assert
    await expect(testHelpers(auth).createUser()).rejects.toThrow(
      'A database hook refused the test user.',
    )
  })

  it('normalizes mixed-case emails on createUser so password sign-in finds the user', async () => {
    // Arrange
    const auth = makeAuth()
    const { createUser } = testHelpers(auth)

    // Act
    const user = await createUser({ email: '  Ada@Example.COM  ', password: PASSWORD })
    const res = await auth.handler(
      post('/sign-in/email', { email: 'ada@example.com', password: PASSWORD }),
    )

    // Assert
    expect(user.email).toBe('ada@example.com')
    expect(res.status).toBe(200)
  })

  it('keeps the full cookie pair when Set-Cookie has no semicolon attributes', () => {
    expect(cookiePair('authward.session=tok123')).toBe('authward.session=tok123')
    expect(cookiePair('authward.session=tok123; Path=/; HttpOnly')).toBe('authward.session=tok123')
  })
})
