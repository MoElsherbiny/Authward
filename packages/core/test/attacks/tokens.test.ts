import { describe, expect, it } from 'vitest'
import { signValue } from '../../src/cookies/signing'
import { emailAuth, request, signUp } from '../fixtures/email-auth'

type Handler = { handler: (request: Request) => Promise<Response> }

async function me(auth: Handler, cookie: string): Promise<unknown> {
  return (await auth.handler(request('/get-session', { cookie }))).json()
}

describe('attacks on tokens and cookies', () => {
  it('refuses a session cookie whose signature was changed', async () => {
    // Arrange
    const { auth } = emailAuth()
    const { cookie } = await signUp(auth)
    const last = cookie.at(-1) === 'A' ? 'B' : 'A'
    const forged = `${cookie.slice(0, -1)}${last}`

    // Act
    const session = await me(auth, forged)

    // Assert
    expect(session).toBeNull()
  })

  it('refuses a session cookie changed in the middle of its signature', async () => {
    // Arrange
    const { auth } = emailAuth()
    const { cookie } = await signUp(auth)
    const at = cookie.lastIndexOf('.') + 5
    const swap = cookie[at] === 'x' ? 'y' : 'x'
    const forged = `${cookie.slice(0, at)}${swap}${cookie.slice(at + 1)}`

    // Act
    const session = await me(auth, forged)

    // Assert
    expect(session).toBeNull()
  })

  it('refuses a token hash from a stolen database row, even signed with the real key', async () => {
    // Arrange
    const { auth, adapter } = emailAuth()
    await signUp(auth)
    const stored = String(adapter.tables.session?.[0]?.tokenHash ?? '')
    const key = await (await auth.$context).keyring.hmacKey('cookie')
    const forged = await signValue(stored, key)

    // Act
    const session = await me(auth, `authward.session_token=${encodeURIComponent(forged)}`)

    // Assert
    expect(stored).toMatch(/^[0-9a-f]{64}$/)
    expect(session).toBeNull()
  })

  it('refuses a session cookie replayed after sign-out', async () => {
    // Arrange
    const { auth } = emailAuth()
    const { cookie } = await signUp(auth)
    await auth.handler(request('/sign-out', { body: {}, cookie }))

    // Act
    const session = await me(auth, cookie)

    // Assert
    expect(session).toBeNull()
  })

  it('refuses a password reset link used a second time', async () => {
    // Arrange
    const { auth, outbox } = emailAuth()
    await signUp(auth)
    await auth.handler(
      request('/request-password-reset', { body: { email: 'ada@example.com', redirectTo: '/' } }),
    )
    const token = outbox.reset[0]?.token
    const reset = (newPassword: string) =>
      auth.handler(request('/reset-password', { body: { token, newPassword } }))
    await reset('a brand new passphrase')

    // Act
    const replay = await reset('the attacker passphrase')

    // Assert
    expect((await replay.json()).code).toBe('INVALID_TOKEN')
  })

  it('refuses a verification token used as a reset token', async () => {
    // Arrange
    const { auth, outbox } = emailAuth({ emailVerification: { sendOnSignUp: true } })
    await signUp(auth)
    const token = outbox.verification[0]?.token

    // Act
    const response = await auth.handler(
      request('/reset-password', { body: { token, newPassword: 'the attacker passphrase' } }),
    )

    // Assert
    expect(token).toBeTruthy()
    expect((await response.json()).code).toBe('INVALID_TOKEN')
  })
})
