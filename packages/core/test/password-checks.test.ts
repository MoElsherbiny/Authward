import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthEvent } from '../src/events/types'
import type { AuthOptions } from '../src/options/types'
import { emailAuth, PASSWORD, request, signUp } from './fixtures/email-auth'

afterEach(() => {
  vi.useRealTimers()
})

/** A signed-in user whose session is an hour old, and every event since. */
async function olderSession(extra: Partial<AuthOptions> = {}) {
  vi.useFakeTimers({ toFake: ['Date'] })
  const events: AuthEvent[] = []
  const setup = emailAuth({ onEvent: (event) => void events.push(event), ...extra })
  const { cookie } = await signUp(setup.auth)
  vi.setSystemTime(Date.now() + 3_600_000)
  const post = async (path: string, body: Record<string, unknown>) => {
    const response = await setup.auth.handler(request(path, { cookie, body }))
    const data = (await response.json()) as { code?: string }
    return { status: response.status, code: data.code }
  }
  return { ...setup, cookie, events, post }
}

describe('guessing the password with a stolen session', () => {
  it.each(['/revoke-other-sessions', '/confirm-password'])(
    'counts tries on %s, reports them and ends the session',
    async (path) => {
      // Arrange
      const { auth, cookie, events, post } = await olderSession()

      // Act
      const codes = []
      for (let i = 0; i < 11; i++) codes.push((await post(path, { password: `guess ${i}` })).code)
      const session = await (await auth.handler(request('/get-session', { cookie }))).json()

      // Assert
      expect(codes.slice(0, 10)).toEqual(Array(10).fill('INVALID_PASSWORD'))
      expect(codes[10]).toBe('UNAUTHORIZED')
      expect(session).toBeNull()
      expect(events.filter((e) => e.type === 'password.check-failed')).toHaveLength(10)
      expect(events.at(-1)).toMatchObject({
        type: 'session.revoked',
        detail: { reason: 'password-guessing' },
      })
    },
  )

  it('shares one count between routes, and a right password clears it', async () => {
    // Arrange
    const { post } = await olderSession()
    const wrong = { currentPassword: 'nope', newPassword: 'a much better passphrase' }
    for (let i = 0; i < 9; i++) await post('/change-password', wrong)

    // Act
    const right = await post('/confirm-password', { password: PASSWORD })
    const afterwards = await post('/change-password', wrong)

    // Assert
    expect(right.status).toBe(200)
    expect(afterwards.code).toBe('INVALID_PASSWORD')
  })
})

describe('sensitive changes', () => {
  const change = { newEmail: 'new@b.co' }

  it('need the password an hour after sign-in, and accept it once confirmed', async () => {
    // Arrange
    const { post } = await olderSession()

    // Act
    const stale = await post('/change-email', change)
    await post('/confirm-password', { password: PASSWORD })
    const confirmed = await post('/change-email', change)
    vi.setSystemTime(Date.now() + 11 * 60_000)
    const later = await post('/change-email', { newEmail: 'other@b.co' })

    // Assert
    expect(stale.code).toBe('SESSION_NOT_FRESH')
    expect(confirmed.status).toBe(200)
    expect(later.code).toBe('SESSION_NOT_FRESH')
  })

  it('always need the password with freshAge 0', async () => {
    // Arrange
    const { post } = await olderSession({ session: { freshAge: 0 } })
    await post('/confirm-password', { password: PASSWORD })

    // Act
    const without = await post('/change-email', change)
    const given = await post('/change-email', { ...change, password: PASSWORD })

    // Assert
    expect(without.code).toBe('SESSION_NOT_FRESH')
    expect(given.status).toBe(200)
  })

  it('warn at start-up when the current address is not asked', () => {
    // Arrange
    const lines: string[] = []

    // Act
    emailAuth({ logger: { log: (_level, message) => void lines.push(message) } })

    // Assert
    expect(lines.join()).toContain('sendChangeEmailConfirmation')
  })
})

describe('profile fields', () => {
  it('refuses a script link as the image at sign-up', async () => {
    // Arrange
    const { auth } = emailAuth()
    const body = { name: 'Ada', email: 'a@b.co', password: PASSWORD, image: 'javascript:alert(1)' }

    // Act
    const response = await auth.handler(request('/sign-up/email', { body }))

    // Assert
    expect(response.status).toBe(400)
  })

  it('clears an optional extra field with null, and keeps a required one', async () => {
    // Arrange
    const { auth, adapter } = emailAuth({
      user: {
        additionalFields: {
          seats: { type: 'number', required: false },
          plan: { type: 'string', defaultValue: 'free' },
        },
      },
    })
    const { cookie } = await signUp(auth)
    const update = (body: unknown) => auth.handler(request('/update-user', { cookie, body }))
    await update({ seats: 3 })

    // Act
    const cleared = await update({ seats: null })
    const refused = await update({ plan: null })

    // Assert
    expect(cleared.status).toBe(200)
    expect(adapter.tables.user?.[0]?.seats).toBeNull()
    expect(refused.status).toBe(400)
    expect(adapter.tables.user?.[0]?.plan).toBe('free')
  })
})
