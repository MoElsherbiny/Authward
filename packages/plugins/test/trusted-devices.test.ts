import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { trustedDevices } from '../src/trusted-devices/plugin'
import { twoFactor } from '../src/two-factor/plugin'
import { Browser, PASSWORD, pluginAuth, signedUp, signIn } from './fixtures/harness'
import { codeFor, enableTotp } from './fixtures/two-factor'

const LAPTOP = { 'user-agent': 'Chrome on macOS' }
const DAY = 86_400_000

function setup(options: Parameters<typeof trustedDevices>[0] = {}) {
  return pluginAuth([trustedDevices(options), twoFactor()])
}

/** Signs in through the challenge, trusting the browser when asked. */
async function passChallenge(browser: Browser, uri: string, trustDevice: boolean) {
  await signIn(browser)
  vi.advanceTimersByTime(30_000)
  return browser.call('/two-factor/verify', { body: { code: await codeFor(uri), trustDevice } })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('trusted devices', () => {
  it('skips the two-factor challenge on a device the user chose to trust', async () => {
    // Arrange
    const { auth, events } = setup()
    const { totpURI } = await enableTotp(await signedUp(auth))
    const laptop = new Browser(auth, LAPTOP)
    await passChallenge(laptop, totpURI, true)
    await laptop.call('/sign-out', { post: true })

    // Act
    const again = await signIn(laptop)

    // Assert
    expect(laptop.has('trusted_device')).toBe(true)
    expect(again.data.session).toBeDefined()
    expect(events.map((e) => e.type)).toContain('trusted-device.added')
  })

  it('still challenges a device that did not ask to be trusted', async () => {
    // Arrange
    const { auth } = setup()
    const { totpURI } = await enableTotp(await signedUp(auth))
    const laptop = new Browser(auth, LAPTOP)
    await passChallenge(laptop, totpURI, false)
    await laptop.call('/sign-out', { post: true })

    // Act
    const again = await signIn(laptop)

    // Assert
    expect(laptop.has('trusted_device')).toBe(false)
    expect(again.data.challenge).toBe('totp')
  })

  it('lists devices with the current one marked, and revokes one', async () => {
    // Arrange
    const { auth } = setup()
    const { totpURI } = await enableTotp(await signedUp(auth))
    const laptop = new Browser(auth, LAPTOP)
    await passChallenge(laptop, totpURI, true)

    // Act
    const listed = await laptop.json<{ devices: { id: string; current: boolean }[] }>(
      '/trusted-devices/list',
    )
    const id = listed.data.devices[0]?.id ?? ''
    const revoked = await laptop.call('/trusted-devices/revoke', { body: { id } })
    const missing = await laptop.call('/trusted-devices/revoke', { body: { id } })
    const after = await laptop.json<{ devices: unknown[] }>('/trusted-devices/list')

    // Assert
    expect(listed.data.devices).toEqual([
      expect.objectContaining({ current: true, userAgent: 'Chrome on macOS' }),
    ])
    expect(listed.data.devices[0]).not.toHaveProperty('tokenHash')
    expect(revoked.status).toBe(200)
    expect(missing.status).toBe(404)
    expect(after.data.devices).toEqual([])
    expect(laptop.has('trusted_device')).toBe(false)
  })

  it('forgets every device when the password changes', async () => {
    // Arrange
    const { auth } = setup()
    const signedIn = await signedUp(auth)
    const { totpURI } = await enableTotp(signedIn)
    const laptop = new Browser(auth, LAPTOP)
    await passChallenge(laptop, totpURI, true)
    const newPassword = 'a brand new passphrase'

    // Act
    await laptop.call('/change-password', {
      body: { currentPassword: PASSWORD, newPassword },
    })
    await laptop.call('/sign-out', { post: true })
    const again = await signIn(laptop, newPassword)

    // Assert
    expect(again.data.challenge).toBe('totp')
  })

  it('stops trusting a device after the set number of days', async () => {
    // Arrange
    const { auth } = setup({ days: 7 })
    const { totpURI } = await enableTotp(await signedUp(auth))
    const laptop = new Browser(auth, LAPTOP)
    await passChallenge(laptop, totpURI, true)
    await laptop.call('/sign-out', { post: true })
    vi.advanceTimersByTime(8 * DAY)

    // Act
    const again = await signIn(laptop)

    // Assert
    expect(again.data.challenge).toBe('totp')
  })

  it('keeps only the newest devices past maxPerUser, and revokes all on request', async () => {
    // Arrange
    const { auth } = setup({ maxPerUser: 2 })
    const signedIn = await signedUp(auth)
    const { totpURI } = await enableTotp(signedIn)
    for (const name of ['one', 'two', 'three'])
      await passChallenge(new Browser(auth, { 'user-agent': name }), totpURI, true)

    // Act
    const listed = await signedIn.json<{ devices: { userAgent: string }[] }>(
      '/trusted-devices/list',
    )
    const all = await signedIn.call('/trusted-devices/revoke-all', { post: true })
    const after = await signedIn.json<{ devices: unknown[] }>('/trusted-devices/list')

    // Assert
    expect(listed.data.devices.map((d) => d.userAgent)).toEqual(['three', 'two'])
    expect(all.status).toBe(200)
    expect(after.data.devices).toEqual([])
  })

  it('ignores a device cookie that belongs to another user', async () => {
    // Arrange
    const { auth } = setup()
    const { totpURI } = await enableTotp(await signedUp(auth))
    const laptop = new Browser(auth, LAPTOP)
    await passChallenge(laptop, totpURI, true)
    await laptop.call('/sign-out', { post: true })
    await laptop.call('/sign-up/email', {
      body: { name: 'Bo', email: 'bo@example.com', password: PASSWORD },
    })

    // Act
    const listed = await laptop.json<{ devices: unknown[] }>('/trusted-devices/list')

    // Assert
    expect(listed.data.devices).toEqual([])
  })

  it('stops trusting devices after a new password even when the clean-up was missed', async () => {
    // Arrange
    const { auth } = setup()
    const { totpURI } = await enableTotp(await signedUp(auth))
    const laptop = new Browser(auth, LAPTOP)
    await passChallenge(laptop, totpURI, true)
    await laptop.call('/sign-out', { post: true })
    const { store, resolved } = await auth.$context
    const newPassword = 'a brand new passphrase'
    vi.advanceTimersByTime(1000)

    // Act: the password row changes, but no event reaches the plugin.
    await store.updateMany('account', [{ field: 'providerId', value: 'credential' }], {
      passwordHash: await resolved.emailAndPassword.hasher.hash(newPassword),
    })
    const again = await signIn(laptop, newPassword)

    // Assert
    expect(await store.count('trustedDevice')).toBe(1)
    expect(again.data.challenge).toBeDefined()
  })
})
