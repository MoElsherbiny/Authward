import { memoryAdapter } from '@authward/memory'
import { describe, expect, it, vi } from 'vitest'
import { passkey } from '../src'
import type { Passkey } from '../src/types'
import { softAuthenticator } from './fixtures/authenticator'
import { BASE, Browser, pluginAuth, signedUp } from './fixtures/harness'

const off = { rateLimit: { enabled: false } }

async function setup(options: Parameters<typeof passkey>[0] = {}) {
  const { auth, events } = pluginAuth([passkey(options)], off)
  const ada = await signedUp(auth)
  const key = await softAuthenticator(BASE, 'app.test')
  return { auth, events, ada, key }
}

type Setup = Awaited<ReturnType<typeof setup>>

async function register({ ada, key }: Pick<Setup, 'ada' | 'key'>, name?: string) {
  const options = await ada.json<never>('/passkey/generate-register-options')
  return ada.json<Passkey & { code?: string }>('/passkey/verify-registration', {
    body: { response: key.create(options.data), ...(name ? { name } : {}) },
  })
}

async function passkeySignIn(browser: Browser, key: Setup['key'], answer = {}) {
  const options = await browser.json<never>('/passkey/generate-authenticate-options')
  const response = await key.get(options.data, answer)
  return {
    response,
    result: await browser.json<Record<string, unknown>>('/sign-in/passkey', { body: { response } }),
  }
}

describe('passkey registration', () => {
  it('adds a passkey to the signed-in user without exposing its key', async () => {
    // Arrange
    const s = await setup()

    // Act
    const added = await register(s, 'Laptop')
    const list = await s.ada.json<Passkey[]>('/passkey/list-user-passkeys')

    // Assert
    expect(added.status).toBe(200)
    expect(added.data).toMatchObject({ name: 'Laptop', deviceType: 'singleDevice' })
    expect(list.data).toHaveLength(1)
    expect(list.data[0]).not.toHaveProperty('publicKey')
    expect(list.data[0]?.transports).toEqual(['internal'])
    expect(s.events.map((event) => event.type)).toContain('passkey.added')
  })

  it('needs a session, and stops at the passkey limit', async () => {
    // Arrange
    const s = await setup({ maxPasskeys: 1 })
    await register(s)
    const stranger = new Browser(s.auth)

    // Act
    const anonymous = await stranger.call('/passkey/generate-register-options')
    const second = await s.ada.json<{ code: string }>('/passkey/generate-register-options')

    // Assert
    expect(anonymous.status).toBe(401)
    expect(second.data.code).toBe('TOO_MANY_PASSKEYS')
  })

  it('refuses a response for another origin, or with no live challenge', async () => {
    // Arrange
    const s = await setup()
    const options = await s.ada.json<never>('/passkey/generate-register-options')
    const phished = s.key.create(options.data, { origin: 'https://evil.test' })

    // Act
    const wrongOrigin = await s.ada.json<{ code: string }>('/passkey/verify-registration', {
      body: { response: phished },
    })
    const noChallenge = await s.ada.json<{ code: string }>('/passkey/verify-registration', {
      body: { response: s.key.create(options.data) },
    })

    // Assert
    expect(wrongOrigin.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
    expect(noChallenge.data.code).toBe('PASSKEY_CHALLENGE_EXPIRED')
  })

  it('refuses a challenge after it expires', async () => {
    // Arrange
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-21T10:00:00Z') })
    const s = await setup({ challengeExpiresIn: 60 })
    const options = await s.ada.json<never>('/passkey/generate-register-options')

    // Act
    vi.setSystemTime(new Date('2026-12-21T10:02:00Z'))
    const late = await s.ada.json<{ code: string }>('/passkey/verify-registration', {
      body: { response: s.key.create(options.data) },
    })
    vi.useRealTimers()

    // Assert
    expect(late.data.code).toBe('PASSKEY_CHALLENGE_EXPIRED')
  })
})

describe('passkey sign-in', () => {
  it('signs in with a passkey and records its use', async () => {
    // Arrange
    const s = await setup()
    await register(s)
    const browser = new Browser(s.auth)

    // Act
    const { result } = await passkeySignIn(browser, s.key)
    const list = await browser.json<Passkey[]>('/passkey/list-user-passkeys')

    // Assert
    expect(result.status).toBe(200)
    expect(result.data).toHaveProperty('session')
    expect(list.data[0]?.lastUsedAt).not.toBeNull()
  })

  it('refuses a replayed answer, a wrong challenge and a cloned key', async () => {
    // Arrange
    const s = await setup()
    await register(s)
    const browser = new Browser(s.auth)
    const { response } = await passkeySignIn(browser, s.key)

    // Act
    const replay = await browser.json<{ code: string }>('/sign-in/passkey', { body: { response } })
    const options = await browser.json<never>('/passkey/generate-authenticate-options')
    const wrong = await s.key.get(options.data, { challenge: 'bm90LXRoZS1jaGFsbGVuZ2U' })
    const mismatch = await browser.json<{ code: string }>('/sign-in/passkey', {
      body: { response: wrong },
    })
    s.key.rewind()
    const cloned = await passkeySignIn(browser, s.key)

    // Assert
    expect(replay.data.code).toBe('PASSKEY_CHALLENGE_EXPIRED')
    expect(mismatch.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
    expect(cloned.result.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
  })

  it('lets only one of two answers at the same moment move the counter', async () => {
    // Arrange
    const s = await setup()
    await register(s)
    const first = new Browser(s.auth)
    const second = new Browser(s.auth)
    const answer = async (browser: Browser) => {
      const options = await browser.json<never>('/passkey/generate-authenticate-options')
      return s.key.get(options.data)
    }
    const answers = [await answer(first), await answer(second)]

    // Act
    const results = await Promise.all(
      [first, second].map((browser, i) =>
        browser.json<{ code?: string }>('/sign-in/passkey', { body: { response: answers[i] } }),
      ),
    )

    // Assert
    expect(results.map((result) => result.status).sort()).toEqual([200, 400])
  })

  it('uses updateMany with the old counter for CAS and rejects when moved !== 1', async () => {
    // Arrange
    const database = memoryAdapter()
    const { auth } = pluginAuth([passkey()], { ...off, database })
    const ada = await signedUp(auth)
    const key = await softAuthenticator(BASE, 'app.test')
    await register({ ada, key })
    const browser = new Browser(auth)
    const updateMany = vi.spyOn(database, 'updateMany')
    const update = vi.spyOn(database, 'update')

    // Act: first sign-in succeeds via updateMany with old counter in where
    const first = await passkeySignIn(browser, key)
    const casCall = updateMany.mock.calls.find(([args]) => args.model === 'passkey')
    const plainUpdateCall = update.mock.calls.find(([args]) => args.model === 'passkey')

    // Act: simulated race where updateMany moves 0 rows
    updateMany.mockResolvedValueOnce(0)
    const raced = await passkeySignIn(new Browser(auth), key)

    // Assert
    expect(first.result.status).toBe(200)
    expect(plainUpdateCall).toBeUndefined()
    expect(casCall?.[0].where).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'id' }),
        expect.objectContaining({ field: 'counter', value: 0 }),
      ]),
    )
    expect(raced.result.status).toBe(400)
    expect(raced.result.data.code).toBe('PASSKEY_VERIFICATION_FAILED')
  })

  it('refuses a passkey that is not registered', async () => {
    // Arrange
    const s = await setup()
    const browser = new Browser(s.auth)

    // Act
    const { result } = await passkeySignIn(browser, s.key)

    // Assert
    expect(result.data.code).toBe('PASSKEY_NOT_FOUND')
  })
})

describe('passkey management', () => {
  it('renames and removes only the owner’s passkeys', async () => {
    // Arrange
    const s = await setup()
    const added = await register(s, 'Phone')
    const eve = new Browser(s.auth)
    await eve.call('/sign-up/email', {
      body: { name: 'Eve', email: 'eve@example.com', password: 'another long password' },
    })

    // Act
    const stolen = await eve.json<{ code: string }>('/passkey/delete-passkey', {
      body: { id: added.data.id },
    })
    const renamed = await s.ada.json<Passkey>('/passkey/update-passkey', {
      body: { id: added.data.id, name: 'Work phone' },
    })
    const removed = await s.ada.json('/passkey/delete-passkey', { body: { id: added.data.id } })
    const list = await s.ada.json<Passkey[]>('/passkey/list-user-passkeys')

    // Assert
    expect(stolen.data.code).toBe('PASSKEY_NOT_FOUND')
    expect(renamed.data.name).toBe('Work phone')
    expect(removed.data).toEqual({ status: true })
    expect(list.data).toEqual([])
    expect(s.events.map((event) => event.type)).toContain('passkey.removed')
  })
})
