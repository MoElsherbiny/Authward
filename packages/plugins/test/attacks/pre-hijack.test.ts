import { describe, expect, it } from 'vitest'
import { apiKey } from '../../src/api-key/plugin'
import { emailOtp } from '../../src/email-otp/plugin'
import { magicLink } from '../../src/magic-link/plugin'
import { twoFactor } from '../../src/two-factor/plugin'
import { BASE, Browser, pluginAuth, signedUp, signIn } from '../fixtures/harness'

const EMAIL = 'ada@example.com'

/** An attacker signs up with Ada's address before she does, and keeps a session and a key. */
async function hijacked() {
  const links: string[] = []
  const codes: string[] = []
  const { auth, events } = pluginAuth(
    [
      magicLink({ sendMagicLink: ({ url }) => void links.push(url) }),
      emailOtp({ sendVerificationOTP: ({ otp }) => void codes.push(otp) }),
      twoFactor(),
      apiKey(),
    ],
    { rateLimit: { enabled: false } },
  )
  const attacker = await signedUp(auth)
  const key = await attacker.json<{ key: string }>('/api-key/create', { body: { name: 'mine' } })
  return { auth, events, attacker, key: key.data.key, links, codes }
}

async function byLink({ auth, links }: Awaited<ReturnType<typeof hijacked>>) {
  const ada = new Browser(auth)
  await ada.json('/sign-in/magic-link', { body: { email: EMAIL } })
  await ada.call((links.at(-1) ?? '').slice(`${BASE}/api/auth`.length))
  return ada
}

async function byCode({ auth, codes }: Awaited<ReturnType<typeof hijacked>>) {
  const ada = new Browser(auth)
  await ada.json('/email-otp/send-verification-otp', { body: { email: EMAIL, type: 'sign-in' } })
  await ada.json('/sign-in/email-otp', { body: { email: EMAIL, otp: codes.at(-1) } })
  return ada
}

describe('an account registered by someone else first', () => {
  it.each([
    ['a magic link', byLink],
    ['an email code', byCode],
  ])('belongs only to the person who proves the email with %s', async (_name, prove) => {
    // Arrange
    const made = await hijacked()

    // Act
    const ada = await prove(made)

    // Assert: Ada is in, and nothing the attacker set up works any more.
    const session = await ada.json<{ user: { emailVerified: boolean } }>('/get-session')
    expect(session.data.user.emailVerified).toBe(true)
    expect((await made.attacker.json('/get-session')).data).toBeNull()
    expect((await signIn(new Browser(made.auth))).status).toBe(401)
    const key = await made.auth.api.verifyApiKey({ body: { key: made.key } })
    expect(key.valid).toBe(false)
    expect(made.events.map((e) => e.type)).toContain('user.credentials-removed')
  })

  it('keeps the password of an account whose email was already verified', async () => {
    // Arrange
    const made = await hijacked()
    await (await made.auth.$context).store.updateMany('user', [], { emailVerified: true })

    // Act
    await byLink(made)

    // Assert
    expect((await signIn(new Browser(made.auth))).status).toBe(200)
  })
})
