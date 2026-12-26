import { afterEach, describe, expect, it, vi } from 'vitest'
import { type AuthOptions, createAuth } from '../src'
import { github } from '../src/social-providers'
import { fakeAdapter } from './fixtures/fake-adapter'

const BASE = 'https://app.test'
const secret = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'
const password = 'a long enough passphrase'

function setup(options: Partial<AuthOptions> = {}) {
  const auth = createAuth({
    secret,
    baseURL: BASE,
    database: fakeAdapter(),
    emailAndPassword: { enabled: true, minPasswordLength: 12 },
    socialProviders: [github({ clientId: 'id', clientSecret: 'top-secret' })],
    ...options,
  } as AuthOptions)
  const call = async (path: string, body?: unknown, cookie = '') => {
    const response = await auth.handler(
      new Request(`${BASE}/api/auth${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { origin: BASE, 'content-type': 'application/json', cookie },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
    const set = response.headers.getSetCookie().map((line) => line.split(';')[0])
    return { status: response.status, body: await response.json(), cookie: set.join('; ') }
  }
  return { auth, call }
}

afterEach(() => {
  vi.useRealTimers()
})

const ADA = { name: 'Ada', email: 'ada@example.com', password }

/** Turns the account into one that signed up without a password. */
async function dropPassword(auth: ReturnType<typeof createAuth>) {
  const { store } = await auth.$context
  await store.deleteMany('account', [{ field: 'providerId', value: 'credential' }])
}

describe('GET /ui-config', () => {
  it('says what is on, and nothing about the settings behind it', async () => {
    // Arrange
    const { call } = setup({ plugins: [{ id: 'magic-link', publicInfo: { days: 7 } }] })
    // Act
    const answer = await call('/ui-config')
    // Assert
    expect(answer.body).toEqual({
      emailPassword: { enabled: true, signUp: true, minPasswordLength: 12 },
      providers: [{ id: 'github', label: 'GitHub' }],
      changeEmail: false,
      deleteAccount: false,
      plugins: { 'magic-link': { days: 7 } },
      hasPassword: null,
    })
    expect(JSON.stringify(answer.body)).not.toContain('secret')
  })

  it('tells a signed-in user whether they have a password', async () => {
    // Arrange
    const { auth, call } = setup()
    const { cookie } = await call('/sign-up/email', ADA)
    // Act
    const before = await call('/ui-config', undefined, cookie)
    await dropPassword(auth)
    const after = await call('/ui-config', undefined, cookie)
    // Assert
    expect([before.body.hasPassword, after.body.hasPassword]).toEqual([true, false])
  })
})

describe('POST /set-password', () => {
  it('gives a user without a password their first one, once', async () => {
    // Arrange
    const { auth, call } = setup()
    const { cookie } = await call('/sign-up/email', ADA)
    await dropPassword(auth)
    // Act
    const weak = await call('/set-password', { newPassword: 'short' }, cookie)
    const set = await call('/set-password', { newPassword: `${password} two` }, cookie)
    const again = await call('/set-password', { newPassword: `${password} three` }, cookie)
    const signIn = await call('/sign-in/email', { email: ADA.email, password: `${password} two` })
    // Assert
    expect(weak.status).toBe(400)
    expect(set.body).toEqual({ status: true })
    expect(again).toMatchObject({ status: 409, body: { code: 'PASSWORD_ALREADY_SET' } })
    expect(signIn.status).toBe(200)
  })

  it('needs a session, and a recent one', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 11, 24) })
    const { auth, call } = setup()
    const { cookie } = await call('/sign-up/email', ADA)
    await dropPassword(auth)
    // Act
    const nobody = await call('/set-password', { newPassword: password })
    vi.setSystemTime(Date.UTC(2026, 11, 26))
    const stale = await call('/set-password', { newPassword: password }, cookie)
    // Assert
    expect(nobody.status).toBe(401)
    expect(stale.body.code).toBe('SESSION_NOT_FRESH')
  })
})

describe('POST /delete-user', () => {
  it.each([
    [{ enabled: true }, 'deleted'],
    [{ enabled: true, gracePeriod: 86_400 }, 'scheduled'],
    [{ enabled: true, sendDeleteAccountVerification: () => undefined }, 'email-sent'],
  ])('says what happened with %o', async (deleteUser, outcome) => {
    // Arrange
    const { call } = setup({ user: { deleteUser } } as Partial<AuthOptions>)
    const { cookie } = await call('/sign-up/email', ADA)
    // Act
    const answer = await call('/delete-user', { password }, cookie)
    // Assert
    expect(answer.body).toEqual({ status: true, outcome })
  })
})
