import { describe, expect, it } from 'vitest'
import { BASE, emailAuth, PASSWORD } from './fixtures/email-auth'
import { signedInUser } from './fixtures/session-helpers'

const BEARER_ON = { session: { bearer: true } }

function get(path: string, headers: Record<string, string>) {
  return new Request(`${BASE}/api/auth${path}`, { headers })
}

function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return new Request(`${BASE}/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

function signedValue(cookie: string): string {
  return cookie.slice(cookie.indexOf('=') + 1)
}

describe('bearer sessions', () => {
  it('reads the session from Authorization: Bearer when bearer is on', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    const { cookie, user } = await signedInUser(await auth.$context)

    // Act
    const response = await auth.handler(
      get('/get-session', { authorization: `Bearer ${signedValue(cookie)}` }),
    )

    // Assert
    expect((await response.json()).user.id).toBe(user.id)
  })

  it('ignores the bearer header when bearer is off', async () => {
    // Arrange
    const { auth } = emailAuth()
    const { cookie } = await signedInUser(await auth.$context)

    // Act
    const response = await auth.handler(
      get('/get-session', { authorization: `Bearer ${signedValue(cookie)}` }),
    )

    // Assert
    expect(await response.json()).toBeNull()
  })

  it('refuses a raw token without its signature', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    const { token } = await signedInUser(await auth.$context)

    // Act
    const response = await auth.handler(get('/get-session', { authorization: `Bearer ${token}` }))

    // Assert
    expect(await response.json()).toBeNull()
  })

  it('refuses a bearer value with a changed signature or odd characters', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    const { cookie } = await signedInUser(await auth.$context)
    const signed = signedValue(cookie)
    const tampered = `${signed.slice(0, -2)}${signed.endsWith('AA') ? 'BB' : 'AA'}`

    // Act
    const bad = await auth.handler(get('/get-session', { authorization: `Bearer ${tampered}` }))
    const odd = await auth.handler(get('/get-session', { authorization: `Bearer ${signed};x` }))

    // Assert
    expect(await bad.json()).toBeNull()
    expect(await odd.json()).toBeNull()
  })

  it('returns the signed token in set-auth-token after sign-in', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    await auth.handler(
      post(
        '/sign-up/email',
        { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
        { origin: BASE },
      ),
    )

    // Act
    const response = await auth.handler(
      post('/sign-in/email', { email: 'ada@example.com', password: PASSWORD }),
    )
    const token = response.headers.get('set-auth-token')
    const session = await auth.handler(get('/get-session', { authorization: `Bearer ${token}` }))

    // Assert
    expect(response.status).toBe(200)
    expect(token).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/)
    expect((await session.json()).user.email).toBe('ada@example.com')
  })

  it('sends no set-auth-token header when bearer is off', async () => {
    // Arrange
    const { auth } = emailAuth()
    await auth.handler(
      post(
        '/sign-up/email',
        { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
        { origin: BASE },
      ),
    )

    // Act
    const response = await auth.handler(
      post('/sign-in/email', { email: 'ada@example.com', password: PASSWORD }),
    )

    // Assert
    expect(response.headers.get('set-auth-token')).toBeNull()
  })

  it('signs out a bearer session so the token stops working', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    const { cookie } = await signedInUser(await auth.$context)
    const authorization = `Bearer ${signedValue(cookie)}`

    // Act
    await auth.handler(post('/sign-out', {}, { authorization }))
    const after = await auth.handler(get('/get-session', { authorization }))

    // Assert
    expect(await after.json()).toBeNull()
  })

  it('still refuses a cross-site bearer call that sends a foreign Origin', async () => {
    // Arrange
    const { auth } = emailAuth(BEARER_ON)
    const { cookie } = await signedInUser(await auth.$context)

    // Act
    const response = await auth.handler(
      post(
        '/sign-out',
        {},
        { authorization: `Bearer ${signedValue(cookie)}`, origin: 'https://evil.test' },
      ),
    )

    // Assert
    expect(response.status).toBe(403)
  })
})
