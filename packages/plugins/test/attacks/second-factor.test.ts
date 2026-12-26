import { describe, expect, it } from 'vitest'
import { magicLink } from '../../src/magic-link/plugin'
import { phoneNumber } from '../../src/phone-number/plugin'
import { twoFactor } from '../../src/two-factor/plugin'
import { BASE, Browser, pluginAuth, signedUp, signIn } from '../fixtures/harness'
import { codeFor, enableTotp } from '../fixtures/two-factor'

const NUMBER = '+14155550123'

function setup() {
  const links: string[] = []
  const codes: string[] = []
  const { auth, events } = pluginAuth(
    [
      twoFactor({ otp: { sendCode: ({ code }) => void codes.push(code) } }),
      magicLink({ sendMagicLink: ({ url }) => void links.push(url) }),
      phoneNumber({ sendOTP: ({ code }) => void codes.push(code) }),
    ],
    { rateLimit: { enabled: false } },
  )
  return { auth, events, links, codes }
}

describe('attacks on the second factor', () => {
  it('limits guesses per user, however many times the password is entered again', async () => {
    // Arrange
    const { auth, events } = setup()
    const { totpURI } = await enableTotp(await signedUp(auth))
    const statuses: number[] = []

    // Act: five guesses for each new challenge, as a script with the password would do.
    for (let round = 0; round < 3; round++) {
      const thief = new Browser(auth)
      await signIn(thief)
      for (let guess = 0; guess < 5; guess++)
        statuses.push((await thief.json('/two-factor/verify', { body: { code: '000000' } })).status)
    }
    const last = new Browser(auth)
    await signIn(last)
    const right = await last.json('/two-factor/verify', { body: { code: await codeFor(totpURI) } })

    // Assert
    expect(statuses.slice(10)).toEqual([429, 429, 429, 429, 429])
    expect(right.status).toBe(429)
    expect(events.filter((e) => e.type === 'sign-in.challenge-failed')).toHaveLength(10)
  }, 30_000)

  it('does not accept the mailbox twice for a user with an authenticator app', async () => {
    // Arrange
    const { auth, links, codes } = setup()
    const owner = await signedUp(auth)
    await (await auth.$context).store.updateMany('user', [], { emailVerified: true })
    await enableTotp(owner)
    const reader = new Browser(auth)
    await reader.json('/sign-in/magic-link', { body: { email: 'ada@example.com' } })

    // Act
    const opened = await reader.call((links.at(-1) ?? '').slice(`${BASE}/api/auth`.length))
    const sent = await reader.call('/two-factor/send-otp', { post: true })

    // Assert
    expect(opened.headers.get('location')).toContain('challenge=totp')
    expect(sent.status).toBe(404)
    expect(codes).toHaveLength(0)
  })

  it('needs a second factor to change the phone number once two-factor is on', async () => {
    // Arrange
    const { auth, codes } = setup()
    const ada = await signedUp(auth)
    await enableTotp(ada)

    // Act
    const sent = await ada.json<{ code: string }>('/phone-number/send-otp', {
      body: { phoneNumber: NUMBER },
    })
    const verify = await ada.json<{ code: string }>('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: '000000' },
    })

    // Assert
    expect(sent.data.code).toBe('STEP_UP_REQUIRED')
    expect(verify.data.code).toBe('STEP_UP_REQUIRED')
    expect(codes).toHaveLength(0)
  })

  it('refuses a phone number change from a session older than freshAge', async () => {
    // Arrange
    const { auth } = setup()
    const ada = await signedUp(auth)
    const context = await auth.$context
    await context.store.updateMany('session', [], {
      createdAt: new Date(Date.now() - 2 * 86_400_000),
    })

    // Act
    const sent = await ada.json<{ code: string }>('/phone-number/send-otp', {
      body: { phoneNumber: NUMBER },
    })

    // Assert
    expect(sent.data.code).toBe('SESSION_NOT_FRESH')
  })
})
