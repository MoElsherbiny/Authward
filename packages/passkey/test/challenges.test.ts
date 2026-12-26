import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { passkey } from '../src'
import { softAuthenticator } from './fixtures/authenticator'
import { BASE, Browser, pluginAuth, signedUp } from './fixtures/harness'

const quiet = { rateLimit: { enabled: false } }
type Answer = { code?: string; session?: unknown }

async function setup(options: Parameters<typeof passkey>[0] = {}, idLength?: number) {
  const { auth, events } = pluginAuth([passkey(options)], quiet)
  const ada = await signedUp(auth)
  const key = await softAuthenticator(BASE, 'app.test', idLength)
  const add = async (answer = {}) => {
    const asked = await ada.json<never>('/passkey/generate-register-options')
    return ada.json<Answer>('/passkey/verify-registration', {
      body: { response: key.create(asked.data, answer) },
    })
  }
  return { auth, events, ada, key, add }
}

const ask = async (browser: Browser) =>
  (await browser.json<never>('/passkey/generate-authenticate-options')).data
const answer = (browser: Browser, response: unknown) =>
  browser.json<Answer>('/sign-in/passkey', { body: { response } })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-24T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('user verification', () => {
  it('is checked at registration and sign-in when the app requires it', async () => {
    // Arrange
    const s = await setup({ authenticatorSelection: { userVerification: 'required' } })
    const refused = await s.add({ userVerified: false })
    const added = await s.add()
    const browser = new Browser(s.auth)

    // Act
    const touchOnly = await answer(
      browser,
      await s.key.get(await ask(browser), { userVerified: false }),
    )
    const verified = await answer(browser, await s.key.get(await ask(browser)))

    // Assert
    expect(refused.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
    expect(added.status).toBe(200)
    expect(touchOnly.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
    expect(verified.status).toBe(200)
  })

  it('is always needed for a step-up', async () => {
    // Arrange
    const s = await setup()
    await s.add()
    vi.advanceTimersByTime(1000)
    const browser = new Browser(s.auth)
    await answer(browser, await s.key.get(await ask(browser)))
    const stepUp = async (userVerified: boolean) => {
      const asked = await browser.json<{ userVerification: string }>('/passkey/step-up-options', {
        post: true,
      })
      const response = await s.key.get(asked.data as never, { userVerified })
      const done = await browser.json<Answer>('/passkey/verify-step-up', { body: { response } })
      return { asked: asked.data.userVerification, status: done.status }
    }

    // Act
    const touchOnly = await stepUp(false)
    const verified = await stepUp(true)

    // Assert
    expect(touchOnly).toEqual({ asked: 'required', status: 400 })
    expect(verified.status).toBe(200)
  })
})

describe('challenges in several tabs', () => {
  it('lets the first tab sign in after a second tab asked too', async () => {
    // Arrange
    const s = await setup()
    await s.add()
    const browser = new Browser(s.auth)
    const first = await ask(browser)
    await ask(browser)

    // Act
    const signedIn = await answer(browser, await s.key.get(first))

    // Assert
    expect(signedIn.status).toBe(200)
  })

  it('says a prompt expired, even when a newer one is still open', async () => {
    // Arrange
    const s = await setup({ challengeExpiresIn: 60 })
    await s.add()
    const browser = new Browser(s.auth)
    const old = await ask(browser)
    vi.advanceTimersByTime(61_000)
    await ask(browser)

    // Act
    const late = await answer(browser, await s.key.get(old))

    // Assert
    expect(late.data.code).toBe('PASSKEY_CHALLENGE_EXPIRED')
  })

  it('uses a challenge up even when the answer is wrong, and binds it to its browser', async () => {
    // Arrange
    const s = await setup()
    await s.add()
    const browser = new Browser(s.auth)
    const asked = await ask(browser)
    const stranger = new Browser(s.auth)
    await ask(stranger)

    // Act
    const elsewhere = await answer(stranger, await s.key.get(asked))
    const phished = await answer(browser, await s.key.get(asked, { origin: 'https://evil.test' }))
    const again = await answer(browser, await s.key.get(asked))

    // Assert
    expect(elsewhere.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
    expect(phished.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
    expect(again.data.code).toBe('PASSKEY_CHALLENGE_EXPIRED')
  })

  it('tells the page how long the challenge works', async () => {
    // Arrange
    const s = await setup({ challengeExpiresIn: 120 })

    // Act and Assert
    expect(await ask(new Browser(s.auth))).toMatchObject({ challengeExpiresIn: 120 })
  })
})

describe('stored passkeys', () => {
  it('accepts the longest credential id WebAuthn allows and signs in with it', async () => {
    // Arrange
    const s = await setup({}, 1023)

    // Act
    const added = await s.add()
    const browser = new Browser(s.auth)
    const signedIn = await answer(browser, await s.key.get(await ask(browser)))
    const [row] = await (await s.auth.$context).store.findMany<{ credentialIdHash: string }>(
      'passkey',
    )

    // Assert
    expect(s.key.id).toHaveLength(1364)
    expect(added.status).toBe(200)
    expect(signedIn.status).toBe(200)
    expect(row?.credentialIdHash.length).toBeLessThan(100)
  })

  it('reports refused sign-ins as failed ones', async () => {
    // Arrange
    const s = await setup()
    await s.add()
    const browser = new Browser(s.auth)
    const stranger = await softAuthenticator(BASE, 'app.test')

    // Act
    await answer(browser, await s.key.get(await ask(browser), { origin: 'https://evil.test' }))
    await answer(browser, await stranger.get(await ask(browser)))

    // Assert
    const failures = s.events.filter((event) => event.type === 'sign-in.failed')
    expect(failures.map((event) => [event.userId !== null, event.detail?.reason])).toEqual([
      [true, 'PASSKEY_VERIFICATION_FAILED'],
      [false, 'PASSKEY_NOT_FOUND'],
    ])
  })
})
