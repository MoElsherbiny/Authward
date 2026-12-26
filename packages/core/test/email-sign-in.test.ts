import { describe, expect, it } from 'vitest'
import { createAuth } from '../src/create-auth'
import { createScryptHasher } from '../src/password/hasher'
import { emailAuth, PASSWORD, request, sessionCookie, signUp } from './fixtures/email-auth'
import { fakeAdapter, TEST_SECRET } from './fixtures/fake-adapter'

describe('sign-up with email', () => {
  it('creates the user, a hashed password and a session', async () => {
    // Arrange
    const { auth, adapter } = emailAuth()

    // Act
    const { response, cookie } = await signUp(auth)
    const body = await response.json()
    const me = await (await auth.handler(request('/get-session', { cookie }))).json()

    // Assert
    expect(body).toMatchObject({ signedIn: true, user: { email: 'ada@example.com' } })
    expect(body.user.passwordHash).toBeUndefined()
    expect(adapter.tables.account?.[0]?.passwordHash).toMatch(/^\$scrypt\$ln=10/)
    expect(me.user.email).toBe('ada@example.com')
  })

  it('stores the email in lower case', async () => {
    // Arrange
    const { auth, adapter } = emailAuth()

    // Act
    await signUp(auth, '  Ada@Example.COM ')

    // Assert
    expect(adapter.tables.user?.[0]?.email).toBe('ada@example.com')
  })

  it('refuses a taken email when verification is off', async () => {
    // Arrange
    const { auth } = emailAuth()
    await signUp(auth)

    // Act
    const response = await auth.handler(
      request('/sign-up/email', {
        body: { name: 'Eve', email: 'ada@example.com', password: PASSWORD },
      }),
    )

    // Assert
    expect(response.status).toBe(422)
    expect((await response.json()).code).toBe('USER_ALREADY_EXISTS')
  })

  it('answers the same for a taken email when verification is required', async () => {
    // Arrange
    const { auth, outbox } = emailAuth({
      emailAndPassword: { enabled: true, requireEmailVerification: true },
    })
    const body = (email: string) => ({ body: { name: 'Ada', email, password: PASSWORD } })
    const first = await auth.handler(request('/sign-up/email', body('ada@example.com')))

    // Act
    const again = await auth.handler(request('/sign-up/email', body('ada@example.com')))

    // Assert
    expect(await again.json()).toEqual(await first.json())
    const names = (response: Response) =>
      response.headers.getSetCookie().map((cookie) => cookie.split('=')[0])
    expect(names(again)).toEqual(names(first))
    expect(names(again)).not.toContain('authward.session_token')
    expect(outbox.verification).toHaveLength(1)
  })

  it('refuses a short password with the field name', async () => {
    // Arrange
    const { auth } = emailAuth()

    // Act
    const response = await auth.handler(
      request('/sign-up/email', { body: { name: 'Ada', email: 'a@b.co', password: 'short' } }),
    )

    // Assert
    expect(response.status).toBe(400)
    expect((await response.json()).issues[0].path).toEqual(['password'])
  })

  it('refuses a weak password when a minimum score is set', async () => {
    // Arrange
    const { auth } = emailAuth({
      emailAndPassword: { enabled: true, minPasswordLength: 8, minPasswordScore: 3 },
    })

    // Act
    const response = await auth.handler(
      request('/sign-up/email', {
        body: { name: 'Ada', email: 'ada@b.co', password: 'password123' },
      }),
    )

    // Assert
    expect((await response.json()).code).toBe('PASSWORD_TOO_WEAK')
  })

  it('answers FEATURE_DISABLED when sign-up is off', async () => {
    // Arrange
    const { auth } = emailAuth({ emailAndPassword: { enabled: true, disableSignUp: true } })

    // Act
    const response = await auth.handler(
      request('/sign-up/email', { body: { name: 'Ada', email: 'a@b.co', password: PASSWORD } }),
    )

    // Assert
    expect(response.status).toBe(404)
  })
})

describe('sign-in with email', () => {
  it('signs in with the right password', async () => {
    // Arrange
    const { auth } = emailAuth()
    await signUp(auth)

    // Act
    const response = await auth.handler(
      request('/sign-in/email', { body: { email: 'ADA@example.com', password: PASSWORD } }),
    )

    // Assert
    expect(response.status).toBe(200)
    expect((await response.json()).user.email).toBe('ada@example.com')
    expect(sessionCookie(response)).toContain('authward.session_token=')
  })

  it('gives one error for a wrong password and an unknown email', async () => {
    // Arrange
    const { auth } = emailAuth()
    await signUp(auth)
    const signIn = (email: string) =>
      auth.handler(request('/sign-in/email', { body: { email, password: 'wrong password!' } }))

    // Act
    const wrong = await signIn('ada@example.com')
    const unknown = await signIn('nobody@example.com')

    // Assert
    expect(wrong.status).toBe(401)
    expect(await wrong.json()).toEqual(await unknown.json())
  })

  it('blocks an unverified email and sends a new link when asked to', async () => {
    // Arrange
    const { auth, outbox } = emailAuth({
      emailAndPassword: { enabled: true, requireEmailVerification: true },
      emailVerification: { sendOnSignIn: true },
    })
    await auth.handler(
      request('/sign-up/email', { body: { name: 'Ada', email: 'ada@b.co', password: PASSWORD } }),
    )

    // Act
    const response = await auth.handler(
      request('/sign-in/email', { body: { email: 'ada@b.co', password: PASSWORD } }),
    )

    // Assert
    expect((await response.json()).code).toBe('EMAIL_NOT_VERIFIED')
    expect(outbox.verification).toHaveLength(2)
  })

  it('upgrades a hash made with older settings', async () => {
    // Arrange
    const adapter = fakeAdapter()
    const options = (logN: number) => ({
      secret: TEST_SECRET,
      database: adapter,
      baseURL: 'http://app.test',
      emailAndPassword: { enabled: true, password: createScryptHasher({ logN }) },
    })
    await signUp(createAuth(options(10)))

    // Act
    await createAuth(options(11)).handler(
      request('/sign-in/email', { body: { email: 'ada@example.com', password: PASSWORD } }),
    )

    // Assert
    expect(adapter.tables.account?.[0]?.passwordHash).toMatch(/^\$scrypt\$ln=11/)
  })

  it('takes about as long for an unknown email as for a wrong password', async () => {
    // Arrange
    const { auth } = emailAuth()
    await signUp(auth)
    const time = async (email: string) => {
      const start = performance.now()
      await auth.handler(
        request('/sign-in/email', { body: { email, password: 'wrong password!' } }),
      )
      return performance.now() - start
    }
    const median = (values: number[]) =>
      values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0
    const known: number[] = []
    const unknown: number[] = []

    // Act
    for (let i = 0; i < 7; i++) {
      known.push(await time('ada@example.com'))
      unknown.push(await time('nobody@example.com'))
    }

    // Assert
    expect(median(unknown)).toBeGreaterThan(median(known) * 0.5)
  })
})

describe('email and password through auth.api', () => {
  it('signs up on the server without an HTTP request', async () => {
    // Arrange
    const { auth } = emailAuth()

    // Act
    const result = await auth.api.signUpEmail({
      body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
    })

    // Assert
    expect(result.signedIn).toBe(true)
    expect(result.user?.email).toBe('ada@example.com')
  })

  it('answers FEATURE_DISABLED until email and password is on', async () => {
    // Arrange
    const auth = createAuth({ secret: TEST_SECRET, database: fakeAdapter() })

    // Act
    const run = auth.api.signInEmail({ body: { email: 'ada@example.com', password: PASSWORD } })

    // Assert
    await expect(run).rejects.toMatchObject({ code: 'FEATURE_DISABLED', status: 404 })
  })
})
