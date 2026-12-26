import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { trustedDevices } from '../src/trusted-devices/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import type { TwoFactorOptions } from '../src/two-factor/types'
import { Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'
import { codeFor, enableTotp } from './fixtures/two-factor'

type Auth = ReturnType<typeof pluginAuth>['auth']
type Setup = { totpURI: string; backupCodes: string[]; code?: string }

const quiet = { rateLimit: { enabled: false } }
const enable = (browser: Browser) =>
  browser.json<Setup>('/two-factor/enable', { body: { password: PASSWORD } })

/** Signs in on a new browser and answers the challenge. */
async function signInWith(auth: Auth, code: string, trustDevice = false) {
  const browser = new Browser(auth)
  await signIn(browser)
  const { status } = await browser.call('/two-factor/verify', { body: { code, trustDevice } })
  return { browser, status }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-24T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('setting up a new authenticator', () => {
  it('keeps the old authenticator and backup codes until the new one shows a code', async () => {
    // Arrange
    const { auth } = pluginAuth([twoFactor()], quiet)
    const ada = await signedUp(auth)
    const old = await enableTotp(ada)
    vi.advanceTimersByTime(60_000)

    // Act: Ada starts again and closes the page.
    const started = await enable(ada)
    const withOldApp = await signInWith(auth, await codeFor(old.totpURI))
    const withOldBackup = await signInWith(auth, old.backupCodes[0] ?? '')
    const withNewApp = await signInWith(auth, await codeFor(started.data.totpURI))
    const withNewBackup = await signInWith(auth, started.data.backupCodes[0] ?? '')

    // Assert
    expect([withOldApp.status, withOldBackup.status]).toEqual([200, 200])
    expect([withNewApp.status, withNewBackup.status]).toEqual([401, 401])
  })

  it('swaps both once the new authenticator is confirmed', async () => {
    // Arrange
    const { auth } = pluginAuth([twoFactor()], quiet)
    const ada = await signedUp(auth)
    const old = await enableTotp(ada)
    const started = await enable(ada)

    // Act
    const oldCode = await ada.call('/two-factor/confirm', {
      body: { code: await codeFor(old.totpURI) },
    })
    const confirmed = await ada.call('/two-factor/confirm', {
      body: { code: await codeFor(started.data.totpURI) },
    })
    vi.advanceTimersByTime(60_000)
    const withOldApp = await signInWith(auth, await codeFor(old.totpURI))
    const withOldBackup = await signInWith(auth, old.backupCodes[0] ?? '')
    const withNewApp = await signInWith(auth, await codeFor(started.data.totpURI))
    const withNewBackup = await signInWith(auth, started.data.backupCodes[0] ?? '')

    // Assert
    expect([oldCode.status, confirmed.status]).toEqual([401, 200])
    expect([withOldApp.status, withOldBackup.status]).toEqual([401, 401])
    expect([withNewApp.status, withNewBackup.status]).toEqual([200, 200])
  })

  it('does not hand the waiting secret to a session without a proof, and forgets it in time', async () => {
    // Arrange
    const { auth } = pluginAuth([twoFactor()], quiet)
    const ada = await signedUp(auth)
    await enableTotp(ada)
    const started = await enable(ada)

    // Act
    const noProof = await ada.json<Setup>('/two-factor/get-totp-uri', { body: {} })
    const withPassword = await ada.json<Setup>('/two-factor/get-totp-uri', {
      body: { password: PASSWORD },
    })
    vi.advanceTimersByTime(3_600_001)
    const late = await ada.call('/two-factor/confirm', {
      body: { code: await codeFor(started.data.totpURI) },
    })

    // Assert
    expect(noProof.data.code).toBe('STEP_UP_REQUIRED')
    expect(withPassword.data.totpURI).toBe(started.data.totpURI)
    expect(late.status).toBe(400)
  })
})

describe('trusted devices after a change to how the user signs in', () => {
  async function trusted(options: TwoFactorOptions = {}) {
    const { auth, events } = pluginAuth([trustedDevices(), twoFactor(options)], {
      ...quiet,
      user: { changeEmail: { enabled: true } },
    })
    const ada = await signedUp(auth)
    const { totpURI } = await enableTotp(ada)
    vi.advanceTimersByTime(60_000)
    const { browser: laptop } = await signInWith(auth, await codeFor(totpURI), true)
    await laptop.call('/sign-out', { post: true })
    return { auth, events, ada, laptop }
  }

  it('stay trusted while nothing changes', async () => {
    // Arrange
    const { laptop } = await trusted()

    // Act and Assert
    expect((await signIn(laptop)).data).toHaveProperty('session')
  })

  it('are forgotten when the authenticator is replaced', async () => {
    // Arrange
    const { ada, laptop } = await trusted()

    // Act
    const started = await enable(ada)
    await ada.call('/two-factor/confirm', { body: { code: await codeFor(started.data.totpURI) } })

    // Assert
    expect((await signIn(laptop)).data.challenge).toBe('totp')
  })

  it('are forgotten when the user signs out everywhere else', async () => {
    // Arrange
    const { ada, laptop } = await trusted()

    // Act
    await ada.call('/revoke-other-sessions', { body: { password: PASSWORD } })

    // Assert
    expect((await signIn(laptop)).data.challenge).toBe('totp')
  })

  it('are not trusted after a password change, even when the event that deletes them is lost', async () => {
    // Arrange
    const { auth, ada, laptop } = await trusted()
    const { store } = await auth.$context
    const newPassword = 'a brand new passphrase'
    const deleteMany = store.deleteMany.bind(store)
    vi.spyOn(store, 'deleteMany').mockImplementation(async (model, where) => {
      if (model === 'trustedDevice') throw new Error('the database blinked')
      return deleteMany(model, where)
    })

    // Act
    await ada.call('/change-password', { body: { currentPassword: PASSWORD, newPassword } })
    const answer = await signIn(laptop, newPassword)
    const listed = await ada.json<{ devices: unknown[] }>('/trusted-devices/list')

    // Assert
    expect(await store.count('trustedDevice')).toBe(1)
    expect(answer.data.challenge).toBe('totp')
    expect(listed.data.devices).toEqual([])
  })

  it('reports new backup codes', async () => {
    // Arrange
    const { ada, events } = await trusted()

    // Act
    await ada.call('/two-factor/generate-backup-codes', { body: { password: PASSWORD } })

    // Assert
    expect(events.at(-1)?.type).toBe('two-factor.backup-codes-replaced')
  })
})

describe('step-up paths', () => {
  const stepUpAuth = (stepUp: NonNullable<TwoFactorOptions['stepUp']>) =>
    pluginAuth([twoFactor({ stepUp }), trustedDevices()], {
      ...quiet,
      user: { changeEmail: { enabled: true } },
    })

  it('refuses a path that protects nothing', () => {
    // Act and Assert
    const invalid = expect.objectContaining({ code: 'INVALID_OPTIONS' })
    expect(() => stepUpAuth({ paths: ['/chnage-email'] })).toThrowError(invalid)
    expect(() => stepUpAuth({ extraPaths: ['/organization/*'] })).toThrowError(invalid)
    expect(() => stepUpAuth({ paths: ['/trusted-devices/*', '/change-email'] })).not.toThrow()
  })

  it('covers reads and prefixes, and extraPaths keeps the default', async () => {
    // Arrange
    const { auth } = stepUpAuth({ extraPaths: ['/trusted-devices/*'] })
    const ada = await signedUp(auth)
    await enableTotp(ada)

    // Act
    const read = await ada.json('/trusted-devices/list')
    const change = await ada.json('/change-email', { body: { newEmail: 'new@example.com' } })

    // Assert
    expect(read.data.code).toBe('STEP_UP_REQUIRED')
    expect(change.data.code).toBe('STEP_UP_REQUIRED')
  })
})
