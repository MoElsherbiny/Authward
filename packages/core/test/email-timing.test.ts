import { describe, expect, it, vi } from 'vitest'
import type { AuthOptions } from '../src/options/types'
import { emailAuth, PASSWORD, request, signUp, testHasher } from './fixtures/email-auth'

const SLOW_MS = 250
const slow = () => new Promise<void>((resolve) => setTimeout(resolve, SLOW_MS))

async function timed(work: () => Promise<unknown>): Promise<number> {
  const started = performance.now()
  await work()
  return performance.now() - started
}

/** An app whose mail service is slow, with one verified and one unverified account. */
function slowMail(extra: Partial<AuthOptions> = {}) {
  const { auth } = emailAuth({
    ...extra,
    emailAndPassword: { enabled: true, sendResetPassword: slow, ...extra.emailAndPassword },
    emailVerification: { sendVerificationEmail: slow },
  })
  const post = (path: string, body: unknown) => () => auth.handler(request(path, { body }))
  return { auth, post }
}

describe('answers that must not reveal an account by timing', () => {
  // Counted, not timed: a busy machine can stall one of two equal requests.
  it('does the same hashing work for an unknown email as for a wrong password', async () => {
    // Arrange
    const checked: string[] = []
    const verify: typeof testHasher.verify = (input) => {
      checked.push(input.hash)
      return testHasher.verify(input)
    }
    const { auth } = emailAuth({
      emailAndPassword: { enabled: true, password: { ...testHasher, verify } },
    })
    await signUp(auth)
    const work = async (email: string) => {
      checked.length = 0
      const body = { email, password: 'wrong password!' }
      const { status } = await auth.handler(request('/sign-in/email', { body }))
      // The algorithm and its cost, without the salt and the key.
      return { status, costs: checked.map((hash) => hash.split('$').slice(1, 3)) }
    }

    // Act
    const known = await work('ada@example.com')
    const unknown = await work('nobody@example.com')

    // Assert
    expect(known).toEqual({ status: 401, costs: [['scrypt', expect.stringMatching(/^ln=10,/)]] })
    expect(unknown).toEqual(known)
  })

  it.each(['/request-password-reset', '/send-verification-email'])(
    '%s takes as long for an unknown address',
    async (path) => {
      // Arrange
      const { auth, post } = slowMail()
      await signUp(auth)

      // Act
      const known = await timed(post(path, { email: 'ada@example.com' }))
      const unknown = await timed(post(path, { email: 'nobody@example.com' }))

      // Assert
      expect(known).toBeGreaterThan(SLOW_MS * 0.8)
      expect(unknown).toBeGreaterThan(SLOW_MS * 0.8)
    },
  )

  it('sign-up takes as long for a taken address when verification is required', async () => {
    // Arrange
    const { post } = slowMail({
      emailAndPassword: { enabled: true, requireEmailVerification: true },
    })
    const body = { name: 'Ada', email: 'ada@example.com', password: PASSWORD }
    await post('/sign-up/email', body)()

    // Act
    const taken = await timed(post('/sign-up/email', body))

    // Assert
    expect(taken).toBeGreaterThan(SLOW_MS * 0.8)
  })

  it('answers at once for both when sends run after the response', async () => {
    // Arrange
    const waitUntil = vi.fn()
    const { auth, post } = slowMail({ advanced: { waitUntil } })
    await signUp(auth)

    // Act
    const path = '/request-password-reset'
    const known = await timed(post(path, { email: 'ada@example.com' }))
    const unknown = await timed(post(path, { email: 'nobody@example.com' }))

    // Assert
    expect(Math.max(known, unknown)).toBeLessThan(SLOW_MS * 0.8)
    expect(waitUntil).toHaveBeenCalled()
  })
})
