import { describe, expect, it, vi } from 'vitest'
import { BASE, emailAuth, PASSWORD, request, signUp, testHasher } from '../fixtures/email-auth'

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`${BASE}/api/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

describe('attacks on requests', () => {
  it('refuses a form posted from another site', async () => {
    // Arrange
    const { auth } = emailAuth()
    const { cookie } = await signUp(auth)

    // Act
    const response = await auth.handler(
      post('/sign-out', {}, { origin: 'https://evil.test', cookie }),
    )

    // Assert
    expect(response.status).toBe(403)
    expect((await response.json()).code).toBe('INVALID_ORIGIN')
  })

  it.each([
    [{ $ne: null }, PASSWORD],
    [['ada@example.com'], PASSWORD],
    ['ada@example.com', { $gt: '' }],
    ["ada@example.com' OR '1'='1", PASSWORD],
  ])('refuses injected input %o', async (email, password) => {
    // Arrange
    const { auth } = emailAuth()
    await signUp(auth)

    // Act
    const response = await auth.handler(request('/sign-in/email', { body: { email, password } }))

    // Assert
    expect(response.status).toBeGreaterThanOrEqual(400)
    expect(response.status).toBeLessThan(500)
    expect(response.headers.getSetCookie()).toEqual([])
  })

  it('ignores fields a user must not set at sign-up', async () => {
    // Arrange
    const { auth, adapter } = emailAuth()

    // Act
    await auth.handler(
      request('/sign-up/email', {
        body: {
          name: 'Mallory',
          email: 'mallory@example.com',
          password: PASSWORD,
          emailVerified: true,
          role: 'admin',
          id: 'admin-user',
        },
      }),
    )

    // Assert
    const user = adapter.tables.user?.[0]
    expect(user?.emailVerified).toBe(false)
    expect(user?.role).toBeUndefined()
    expect(user?.id).not.toBe('admin-user')
  })

  it.each(['https://evil.test/steal', '//evil.test', 'javascript:alert(1)', '/\\evil.test'])(
    'refuses %s as a redirect target',
    async (callbackURL) => {
      // Arrange
      const { auth } = emailAuth()
      await signUp(auth)

      // Act
      const response = await auth.handler(
        request('/sign-in/email', {
          body: { email: 'ada@example.com', password: PASSWORD, callbackURL },
        }),
      )

      // Assert
      expect((await response.json()).code).toBe('INVALID_CALLBACK_URL')
    },
  )

  it('does the same password work for an unknown email as for a known one', async () => {
    // Arrange
    const { auth } = emailAuth()
    await signUp(auth)
    const verify = vi.spyOn(testHasher, 'verify')

    // Act
    await auth.handler(
      request('/sign-in/email', { body: { email: 'ada@example.com', password: 'wrong one here' } }),
    )
    await auth.handler(
      request('/sign-in/email', {
        body: { email: 'nobody@example.com', password: 'wrong one here' },
      }),
    )

    // Assert
    expect(verify).toHaveBeenCalledTimes(2)
    verify.mockRestore()
  })
})
