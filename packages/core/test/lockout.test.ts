import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAuth } from '../src/create-auth'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'
import { fakeStorage } from './fixtures/fake-storage'

const LOCKOUT = { maxFailures: 3, window: 600, duration: 900 }
type Handler = { handler: (request: Request) => Promise<Response> }

function signIn(auth: Handler, email: string, password: string): Promise<Response> {
  return auth.handler(request('/sign-in/email', { body: { email, password } }))
}

async function failTimes(auth: Handler, email: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await signIn(auth, email, 'wrong password here')
}

afterEach(() => {
  vi.useRealTimers()
})

describe('account lockout', () => {
  it('locks the email after too many wrong passwords, even with the right one', async () => {
    // Arrange
    const { auth } = emailAuth({ emailAndPassword: { enabled: true, lockout: LOCKOUT } })
    await signUp(auth)
    await failTimes(auth, 'ada@example.com', 3)

    // Act
    const response = await signIn(auth, 'ada@example.com', PASSWORD)

    // Assert
    expect(response.status).toBe(429)
    expect((await response.json()).code).toBe('TOO_MANY_REQUESTS')
  })

  it('answers the same way for an email with no account', async () => {
    // Arrange
    const { auth } = emailAuth({ emailAndPassword: { enabled: true, lockout: LOCKOUT } })
    await failTimes(auth, 'nobody@example.com', 3)

    // Act
    const response = await signIn(auth, 'nobody@example.com', PASSWORD)

    // Assert
    expect(response.status).toBe(429)
  })

  it('counts Ada@Example.com and ada@example.com as one email', async () => {
    // Arrange
    const { auth } = emailAuth({ emailAndPassword: { enabled: true, lockout: LOCKOUT } })
    await signUp(auth)
    await failTimes(auth, ' Ada@Example.com', 3)

    // Act
    const response = await signIn(auth, 'ada@example.com', PASSWORD)

    // Assert
    expect(response.status).toBe(429)
  })

  it('clears the count after a successful sign-in', async () => {
    // Arrange
    const { auth } = emailAuth({ emailAndPassword: { enabled: true, lockout: LOCKOUT } })
    await signUp(auth)
    await failTimes(auth, 'ada@example.com', 2)
    await signIn(auth, 'ada@example.com', PASSWORD)
    await failTimes(auth, 'ada@example.com', 2)

    // Act
    const response = await signIn(auth, 'ada@example.com', PASSWORD)

    // Assert
    expect(response.status).toBe(200)
  })

  it('ends the lock once the duration has passed', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'] })
    const { auth } = emailAuth({ emailAndPassword: { enabled: true, lockout: LOCKOUT } })
    await signUp(auth)
    await failTimes(auth, 'ada@example.com', 3)
    vi.setSystemTime(Date.now() + 901_000)

    // Act
    const response = await signIn(auth, 'ada@example.com', PASSWORD)

    // Assert
    expect(response.status).toBe(200)
  })

  it('ends the lock when the password is reset', async () => {
    // Arrange
    const { auth, outbox } = emailAuth({ emailAndPassword: { enabled: true, lockout: LOCKOUT } })
    await signUp(auth)
    await failTimes(auth, 'ada@example.com', 3)
    await auth.handler(
      request('/request-password-reset', { body: { email: 'ada@example.com', redirectTo: '/' } }),
    )
    const token = outbox.reset[0]?.token
    const newPassword = 'a brand new passphrase'
    await auth.handler(request('/reset-password', { body: { token, newPassword } }))

    // Act
    const response = await signIn(auth, 'ada@example.com', newPassword)

    // Assert
    expect(response.status).toBe(200)
  })

  it('never locks when lockout is false', async () => {
    // Arrange
    const { auth } = emailAuth({ emailAndPassword: { enabled: true, lockout: false } })
    await signUp(auth)
    await failTimes(auth, 'ada@example.com', 12)

    // Act
    const response = await signIn(auth, 'ada@example.com', PASSWORD)

    // Assert
    expect(response.status).toBe(200)
  })

  it('stores a keyed hash, never the email, in secondary storage', async () => {
    // Arrange
    const storage = fakeStorage()
    const { auth } = emailAuth({
      secondaryStorage: storage,
      emailAndPassword: { enabled: true, lockout: LOCKOUT },
    })
    await signUp(auth)

    // Act
    await failTimes(auth, 'ada@example.com', 3)

    // Assert
    const keys = [...storage.entries.keys()]
    expect(keys.filter((key) => key.startsWith('lockout:')).length).toBeGreaterThan(0)
    // Random hashes can spell a short name such as "ada", but never hold an "@" or a ".".
    expect(keys.join(' ')).not.toMatch(/ada@|example\.com/i)
    expect((await signIn(auth, 'ada@example.com', PASSWORD)).status).toBe(429)
  })

  it('shares counts across servers through the rateLimit table', async () => {
    // Arrange
    const options = {
      rateLimit: { storage: 'database' as const },
      emailAndPassword: { enabled: true, lockout: LOCKOUT },
    }
    const first = emailAuth(options)
    const second = createAuth({ ...first.auth.options, database: first.adapter })
    await signUp(first.auth)
    await failTimes(first.auth, 'ada@example.com', 3)

    // Act
    const response = await signIn(second, 'ada@example.com', PASSWORD)

    // Assert
    expect(response.status).toBe(429)
  })
})
