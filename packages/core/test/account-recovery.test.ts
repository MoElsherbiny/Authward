import { afterEach, describe, expect, it, vi } from 'vitest'
import { savePasswordHash } from '../src/credentials/accounts'
import { createScryptHasher } from '../src/password/hasher'
import {
  confirmLink,
  emailAuth,
  PASSWORD,
  request,
  signUp,
  testHasher,
} from './fixtures/email-auth'

const EMAIL = 'ada@example.com'
const NEW_PASSWORD = 'a much better passphrase'
afterEach(() => {
  vi.useRealTimers()
})

type Setup = ReturnType<typeof emailAuth>

const signIn = (auth: Setup['auth'], password: string, cookie = '') =>
  auth.handler(request('/sign-in/email', { cookie, body: { email: EMAIL, password } }))
const askReset = (auth: Setup['auth'], email = EMAIL) =>
  auth.handler(request('/request-password-reset', { body: { email } }))
const reset = (auth: Setup['auth'], token: string | undefined) =>
  auth.handler(request('/reset-password', { body: { token, newPassword: NEW_PASSWORD } }))
const codeOf = async (response: Response) => ((await response.json()) as { code?: string }).code

describe('recovering an account', () => {
  it('cancels an email change an intruder asked for before the reset', async () => {
    // Arrange
    const { auth, adapter, outbox } = emailAuth()
    const { cookie } = await signUp(auth)
    await auth.handler(request('/change-email', { cookie, body: { newEmail: 'evil@b.co' } }))
    const intruderLink = outbox.verification.at(-1)?.url
    await askReset(auth)

    // Act
    await reset(auth, outbox.reset[0]?.token)
    const response = await auth.handler(confirmLink(intruderLink))

    // Assert
    expect(response.status).toBe(400)
    expect(adapter.tables.user?.[0]?.email).toBe(EMAIL)
  })

  it('cancels earlier links after a password change and after an email change', async () => {
    // Arrange
    const { auth, outbox } = emailAuth()
    const { cookie } = await signUp(auth)
    await askReset(auth)
    const beforeChange = outbox.reset.at(-1)?.token
    const changed = await auth.handler(
      request('/change-password', {
        cookie,
        body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
      }),
    )
    const fresh = changed.headers.getSetCookie()[0]?.split(';')[0] ?? ''
    await askReset(auth)
    const beforeEmail = outbox.reset.at(-1)?.token

    // Act
    const afterPassword = await reset(auth, beforeChange)
    await auth.handler(request('/change-email', { cookie: fresh, body: { newEmail: 'new@b.co' } }))
    await auth.handler(confirmLink(outbox.verification.at(-1)?.url))
    const afterEmail = await reset(auth, beforeEmail)

    // Assert
    expect(await codeOf(afterPassword)).toBe('INVALID_TOKEN')
    expect(await codeOf(afterEmail)).toBe('INVALID_TOKEN')
  })

  it("keeps the owner's reset link working while a stranger asks for more", async () => {
    // Arrange
    const { auth, outbox } = emailAuth()
    vi.useFakeTimers({ toFake: ['Date'] })
    await signUp(auth)
    for (let i = 0; i < 8; i++) {
      vi.setSystemTime(Date.now() + 1000)
      await askReset(auth)
    }

    // Act
    const last = outbox.reset.length
    const used = await reset(auth, outbox.reset[last - 3]?.token)
    const others = await reset(auth, outbox.reset[last - 1]?.token)

    // Assert
    expect(last).toBe(5)
    expect(used.status).toBe(200)
    expect(await codeOf(others)).toBe('INVALID_TOKEN')
  })

  it('lets the owner in on a known device while a stranger holds the account locked', async () => {
    // Arrange
    const { auth } = emailAuth()
    await signUp(auth)
    const first = await signIn(auth, PASSWORD)
    const device =
      first.headers
        .getSetCookie()
        .find((c) => c.includes('known_device'))
        ?.split(';')[0] ?? ''
    for (let i = 0; i < 10; i++) await signIn(auth, 'a wrong password')

    // Act
    const stranger = await signIn(auth, PASSWORD)
    const owner = await signIn(auth, PASSWORD, device)

    // Assert
    expect(stranger.status).toBe(429)
    expect(owner.status).toBe(200)
  })

  it('still limits guesses made with a known device cookie', async () => {
    // Arrange
    const { auth } = emailAuth()
    await signUp(auth)
    const first = await signIn(auth, PASSWORD)
    const device =
      first.headers
        .getSetCookie()
        .find((c) => c.includes('known_device'))
        ?.split(';')[0] ?? ''
    for (let i = 0; i < 10; i++) await signIn(auth, 'a wrong password', device)

    // Act
    const response = await signIn(auth, PASSWORD, device)

    // Assert
    expect(response.status).toBe(429)
  })

  it('changes the email of a user whose id holds colons and spaces', async () => {
    // Arrange
    let next = 0
    const { auth, adapter, outbox } = emailAuth({
      advanced: { generateId: () => `user: ${++next}` },
    })
    const { cookie } = await signUp(auth)

    // Act
    await auth.handler(request('/change-email', { cookie, body: { newEmail: 'new@b.co' } }))
    await auth.handler(confirmLink(outbox.verification.at(-1)?.url))

    // Assert
    expect(adapter.tables.user?.[0]?.email).toBe('new@b.co')
  })
})

describe('a reset that finishes while the old password is being checked', () => {
  /** A hasher that runs `during` right after it accepted a password, or while it upgrades it. */
  function racing(during: () => Promise<void>, step: 'verify' | 'hash') {
    let armed = false
    return {
      arm: () => {
        armed = true
      },
      hasher: {
        ...testHasher,
        needsRehash: () => armed,
        async verify(input: { hash: string; password: string }) {
          const valid = await testHasher.verify(input)
          if (armed && step === 'verify') await during()
          return valid
        },
        async hash(password: string) {
          if (armed && step === 'hash') await during()
          return testHasher.hash(password)
        },
      },
    }
  }

  it.each(['verify', 'hash'] as const)('refuses the old password (%s)', async (step) => {
    // Arrange
    const newHash = await testHasher.hash(NEW_PASSWORD)
    const race = racing(async () => {
      const context = await setup.auth.$context
      const account = setup.adapter.tables.account?.[0]
      if (account) await savePasswordHash(context, account as never, newHash)
    }, step)
    const setup = emailAuth({ emailAndPassword: { enabled: true, password: race.hasher } })
    await signUp(setup.auth)
    race.arm()

    // Act
    const response = await signIn(setup.auth, PASSWORD)

    // Assert
    expect(await codeOf(response)).toBe('INVALID_EMAIL_OR_PASSWORD')
    expect(setup.adapter.tables.account?.[0]?.passwordHash).toBe(newHash)
  })
})

describe('createScryptHasher', () => {
  it('refuses settings that every hash would fail on, and hashes stored with them', async () => {
    // Act
    const tooMuch = () => createScryptHasher({ logN: 18 })
    const stored = `$scrypt$ln=20,r=8,p=1$${'a'.repeat(22)}$${'a'.repeat(43)}`

    // Assert
    expect(tooMuch).toThrow('256 MiB')
    expect(() => createScryptHasher({ logN: 17 })).not.toThrow()
    expect(await testHasher.verify({ hash: stored, password: 'x' })).toBe(false)
  })
})
