import { describe, expect, it } from 'vitest'
import { emailAuth, request, signUp } from '../fixtures/email-auth'

// Each path looks local, but a URL parser turns it into `//evil.test`, another site.
const ESCAPES = ['/.//evil.test', '/..//evil.test', '/%2e//evil.test', '/a/..//evil.test']

describe('redirects that try to leave the app', () => {
  it.each(ESCAPES)('a reset request cannot put %s in the emailed link', async (redirectTo) => {
    // Arrange
    const links: string[] = []
    const { auth } = emailAuth({
      emailAndPassword: {
        enabled: true,
        sendResetPassword: ({ url }) => void links.push(url),
      },
    })
    await signUp(auth)

    // Act
    const response = await auth.handler(
      request('/request-password-reset', { body: { email: 'ada@example.com', redirectTo } }),
    )

    // Assert
    expect(response.status).toBe(400)
    expect(links).toHaveLength(0)
  })

  it.each(ESCAPES)('an emailed link edited to %s is refused', async (callbackURL) => {
    // Arrange
    const { auth } = emailAuth()
    const query = `callbackURL=${encodeURIComponent(callbackURL)}`

    // Act
    const reset = await auth.handler(request(`/reset-password/token?${query}`))
    const verify = await auth.handler(request(`/verify-email?token=x&${query}`))

    // Assert
    expect(reset.headers.get('location')).toBeNull()
    expect(verify.headers.get('location')).toBeNull()
  })
})
