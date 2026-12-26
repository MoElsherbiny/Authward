import { describe, expect, it } from 'vitest'
import { createAuth } from '../../src/create-auth'
import {
  BASE,
  emailAuth,
  PASSWORD,
  request,
  sessionCookie,
  signUp,
  testHasher,
} from '../fixtures/email-auth'
import { fakeAdapter, TEST_SECRET } from '../fixtures/fake-adapter'

function signIn(email: string, cookie?: string): Request {
  return request('/sign-in/email', {
    body: { email, password: PASSWORD },
    ...(cookie ? { cookie } : {}),
  })
}

describe('attacks on sessions and requests', () => {
  it('gives a new session token at sign-in, even when the browser already holds one', async () => {
    // Arrange
    const { auth } = emailAuth()
    await signUp(auth, 'ada@example.com')
    const { cookie: planted } = await signUp(auth, 'mallory@example.com')

    // Act
    const response = await auth.handler(signIn('ada@example.com', planted))
    const fresh = sessionCookie(response)
    const session = await auth.handler(request('/get-session', { cookie: fresh }))

    // Assert
    expect(fresh).not.toBe(planted)
    expect((await session.json()).user.email).toBe('ada@example.com')
  })

  it('sets the session cookie HttpOnly, Secure and SameSite=Lax on an https app', async () => {
    // Arrange
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      baseURL: 'https://app.test',
      emailAndPassword: { enabled: true, password: testHasher },
    })
    const signUpRequest = new Request('https://app.test/api/auth/sign-up/email', {
      method: 'POST',
      headers: { origin: 'https://app.test', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Ada', email: 'ada@example.com', password: PASSWORD }),
    })

    // Act
    const response = await auth.handler(signUpRequest)
    const cookie = response.headers.getSetCookie().find((c) => c.includes('session_token=')) ?? ''

    // Assert
    expect(cookie).toMatch(/; HttpOnly/i)
    expect(cookie).toMatch(/; Secure/i)
    expect(cookie).toMatch(/; SameSite=Lax/i)
    expect(cookie).toMatch(/; Path=\//i)
  })

  it('sends answers that are never cached, sniffed, framed or leaked in a Referer', async () => {
    // Arrange
    const { auth } = emailAuth()
    const { cookie } = await signUp(auth)

    // Act
    const response = await auth.handler(request('/get-session', { cookie }))

    // Assert
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
  })

  it('does not let a JSON body change Object.prototype', async () => {
    // Arrange
    const { auth } = emailAuth()
    const body = '{"email":"ada@example.com","password":"x","__proto__":{"polluted":true}}'

    // Act
    await auth.handler(
      new Request(`${BASE}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { origin: BASE, 'content-type': 'application/json' },
        body,
      }),
    )

    // Assert
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('refuses a body that is too large or not JSON before reading it', async () => {
    // Arrange
    const { auth } = emailAuth()
    const headers = { origin: BASE, 'content-type': 'application/json' }
    const huge = JSON.stringify({ email: 'a@example.com', password: 'x'.repeat(2_000_000) })

    // Act
    const big = await auth.handler(
      new Request(`${BASE}/api/auth/sign-in/email`, { method: 'POST', headers, body: huge }),
    )
    const text = await auth.handler(
      new Request(`${BASE}/api/auth/sign-in/email`, {
        method: 'POST',
        headers: { origin: BASE, 'content-type': 'text/plain' },
        body: 'email=a@example.com',
      }),
    )

    // Assert
    expect(big.status).toBe(413)
    expect(text.status).toBe(415)
  })

  it('does not put an attacker host into a reset link when baseURL is not set', async () => {
    // Arrange
    const sent: string[] = []
    const auth = createAuth({
      secret: TEST_SECRET,
      database: fakeAdapter(),
      emailAndPassword: {
        enabled: true,
        password: testHasher,
        sendResetPassword: ({ url }) => void sent.push(url),
      },
    })
    await auth.api.signUpEmail({
      body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
    })

    // Act
    const response = await auth.handler(
      new Request('http://evil.test/api/auth/request-password-reset', {
        method: 'POST',
        headers: { origin: 'http://evil.test', 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'ada@example.com' }),
      }),
    )

    // Assert
    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(sent.filter((url) => url.includes('evil.test'))).toEqual([])
  })

  it('refuses a session token changed in case or with an encoded space added', async () => {
    // Arrange
    const { auth } = emailAuth()
    const { cookie } = await signUp(auth)
    const [name, value = ''] = cookie.split('=')
    const variants = [`${name}=${value.toUpperCase()}`, `${name}=${value}%20`]

    // Act
    const answers = await Promise.all(
      variants.map(async (variant) => {
        const response = await auth.handler(request('/get-session', { cookie: variant }))
        return response.json()
      }),
    )

    // Assert
    expect(answers.filter((answer) => answer?.user)).toHaveLength(0)
  })
})
