import { createAuth } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { admin, emailOtp, twoFactor } from '@authward/plugins'
import { createInbox, createTestAuth, plainTextHasher, testHelpers } from '@authward/test-utils/app'
import { describe, expect, it } from 'vitest'

const BASE = 'http://localhost:3000'
const post = (path: string, body: unknown, headers = new Headers({ origin: BASE })) => {
  headers.set('content-type', 'application/json')
  const init = { method: 'POST', headers, body: JSON.stringify(body) }
  return new Request(`${BASE}/api/auth${path}`, init)
}

describe('createTestAuth', () => {
  it('signs a user in with the fields a test needs, past two-factor', async () => {
    // Arrange
    const { auth, signInAs } = createTestAuth({
      database: memoryAdapter(),
      plugins: [admin(), twoFactor()],
    })
    const boss = await signInAs({ email: 'ada@example.com', role: 'admin', twoFactorEnabled: true })
    const person = await signInAs()

    // Act
    const session = await auth.api.getSession({ headers: boss.headers })
    const list = await auth.api.listUsers({ headers: boss.headers, query: {} })
    const refused = auth.api.listUsers({ headers: person.headers, query: {} })

    // Assert
    expect(session?.user.email).toBe('ada@example.com')
    expect(list.users).toHaveLength(2)
    await expect(refused).rejects.toMatchObject({ status: 403 })
  })

  it('gives headers that pass the CSRF check, and the same user again by id', async () => {
    // Arrange
    const { auth, createUser, signInAs } = createTestAuth({ database: memoryAdapter() })
    const user = await createUser({ name: 'Ada' })
    const [first, second] = [await signInAs(user), await signInAs(user.id)]

    // Act
    const response = await auth.handler(post('/update-user', { name: 'Bo' }, first.headers))

    // Assert
    expect(response.status).toBe(200)
    expect(second.user.id).toBe(user.id)
    expect(second.session.id).not.toBe(first.session.id)
    await expect(signInAs('nobody')).rejects.toThrow('no user with the id "nobody"')
  })

  it('collects emails, so a test can follow the link and use the new password', async () => {
    // Arrange
    const { auth, createUser, inbox } = createTestAuth({ database: memoryAdapter() })
    await createUser({ email: 'ada@example.com', password: 'the first passphrase' })

    // Act
    await auth.handler(post('/request-password-reset', { email: 'ada@example.com' }))
    await expect.poll(() => inbox.all('ada@example.com')).toHaveLength(1)
    const { code, url } = inbox.last('reset-password', 'ada@example.com')
    const newPassword = 'the second passphrase'
    const reset = await auth.handler(post('/reset-password', { token: code, newPassword }))
    const signIn = await auth.handler(
      post('/sign-in/email', { email: 'ada@example.com', password: newPassword }),
    )

    // Assert
    expect(url).toContain(BASE)
    expect([reset.status, signIn.status]).toEqual([200, 200])
    inbox.clear()
    expect(() => inbox.last('reset-password')).toThrow('The inbox has: nothing.')
  })

  it('shares its inbox with plugins', async () => {
    // Arrange
    const inbox = createInbox()
    const { auth } = createTestAuth({
      database: memoryAdapter(),
      inbox,
      plugins: [emailOtp({ sendVerificationOTP: inbox.capture('email-otp') })],
    })

    // Act
    const body = { email: 'new@example.com', type: 'sign-in' }
    const response = await auth.handler(post('/email-otp/send-verification-otp', body))

    // Assert
    expect(response.status).toBe(200)
    await expect.poll(() => inbox.all()).toHaveLength(1)
    expect(inbox.last('email-otp', 'new@example.com').code).toMatch(/^\d{6}$/)
  })
})

describe('testHelpers', () => {
  it('works on an app’s own instance, with cookies for a browser', async () => {
    // Arrange
    const auth = createAuth({
      secret: crypto.randomUUID() + crypto.randomUUID(),
      baseURL: 'https://app.example.com',
      database: memoryAdapter(),
      emailAndPassword: { enabled: true, password: plainTextHasher },
    })

    // Act
    const { cookies, cookie, session } = await testHelpers(auth).signInAs()

    // Assert
    expect(cookies).toEqual([
      {
        name: expect.stringContaining('session_token'),
        value: cookie.slice(cookie.indexOf('=') + 1),
        domain: 'app.example.com',
        path: '/',
        expires: Math.floor(session.expiresAt.getTime() / 1000),
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
      },
    ])
    expect(await auth.api.getSession({ headers: new Headers({ cookie }) })).toMatchObject({
      session: { id: session.id },
    })
  })
})
