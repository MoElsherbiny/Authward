import type { AuthPlugin } from '@authward/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apiKey, auditLog, privacy, riskChecks, twoFactor } from '../src'
import { everythingAuth, NUMBER, type Order, rowsNaming } from './fixtures/everything'
import { pluginAuth, proveSession } from './fixtures/harness'
import { scimAuth } from './fixtures/scim'
import { codeFor } from './fixtures/two-factor'

const ORDERS: Order[] = ['as documented', 'reversed']

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-24T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe.each(ORDERS)('every plugin on, %s', (order) => {
  it('asks a new device for the second step, trusts it, and stops after a password change', async () => {
    // Arrange
    const app = everythingAuth(order)
    const ada = await app.person('Ada')
    const { totpURI } = await ada.setUpTotp()
    const laptop = app.device()
    vi.advanceTimersByTime(60_000)

    // Act
    const first = await app.signInOn(laptop, ada.email)
    const passed = await laptop.call('/two-factor/verify', {
      body: { code: await codeFor(totpURI), trustDevice: true },
    })
    await laptop.call('/sign-out', { post: true })
    const trusted = await app.signInOn(laptop, ada.email)
    await proveSession(app.auth, ada.browser)
    const changed = await ada.browser.call('/change-email', {
      body: { newEmail: 'ada.new@example.com' },
    })
    await laptop.call('/sign-out', { post: true })
    const after = await app.signInOn(laptop, 'ada.new@example.com')

    // Assert
    expect(first.data.challenge).toBe('totp')
    expect(passed.status).toBe(200)
    expect(trusted.data).toHaveProperty('session')
    expect(changed.status).toBe(200)
    expect(after.data.challenge).toBe('totp')
  })

  it('wants a captcha after wrong passwords, codes and second steps together', async () => {
    // Arrange
    const app = everythingAuth(order)
    const ada = await app.person('Ada')
    await ada.setUpTotp()
    const bot = app.device()

    // Act
    await bot.call('/sign-in/email', { body: { email: ada.email, password: 'wrong password' } })
    await bot.call('/sign-in/email-otp', { body: { email: ada.email, otp: '000000' } })
    await app.signInOn(bot, ada.email)
    await bot.call('/two-factor/verify', { body: { code: '000000' } })
    const next = await app.signInOn(bot, ada.email)

    // Assert
    expect(next.data.code).toBe('CAPTCHA_REQUIRED')
  })

  it('keeps a guest who added a phone number when they switch to another account', async () => {
    // Arrange
    const app = everythingAuth(order)
    const ada = await app.person('Ada')
    const phone = app.device()
    const guest = await phone.json<{ user: { id: string } }>('/sign-in/anonymous', { post: true })
    const id = guest.data.user.id
    await phone.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    await phone.call('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: app.outbox.texts.at(-1) },
    })

    // Act
    await app.signInOn(phone, ada.email)
    await phone.call('/two-factor/verify', { body: { code: app.outbox.codes.at(-1) } })
    const { data: session } = await phone.json<{ user: { id: string } }>('/get-session')
    const { store } = await app.auth.$context

    // Assert
    expect(session.user.id).toBe(ada.id)
    expect(await store.findOne('user', [{ field: 'id', value: id }])).toMatchObject({
      isAnonymous: false,
      phoneNumber: NUMBER,
    })
    expect(app.linked).toEqual([])
  })

  it('does not let an admin who acts as a user touch how that user signs in', async () => {
    // Arrange
    const app = everythingAuth(order)
    const boss = await app.person('Boss')
    const ada = await app.person('Ada')
    const { store } = await app.auth.$context
    await store.update('user', [{ field: 'id', value: boss.id }], { role: 'admin' })
    await proveSession(app.auth, boss.browser)

    // Act
    const acting = await boss.browser.call('/admin/impersonate-user', { body: { userId: ada.id } })
    const { data: session } = await boss.browser.json<{ user: { id: string } }>('/get-session')
    const attempts = await Promise.all([
      boss.browser.call('/api-key/create', { body: { name: 'mine' } }),
      boss.browser.call('/two-factor/enable', { body: {} }),
      boss.browser.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } }),
      boss.browser.call('/change-email', { body: { newEmail: 'boss2@example.com' } }),
    ])

    // Assert
    expect(acting.status).toBe(200)
    expect(session.user.id).toBe(ada.id)
    expect(attempts.map((attempt) => attempt.status)).toEqual([403, 403, 403, 403])
    expect(app.outbox.texts).toEqual([])
  })

  it('leaves no row that names a deleted user, whatever they used', async () => {
    // Arrange
    const app = everythingAuth(order)
    const ada = await app.person('Ada')
    await ada.browser.call('/phone-number/send-otp', { body: { phoneNumber: NUMBER } })
    await ada.browser.call('/phone-number/verify', {
      body: { phoneNumber: NUMBER, code: app.outbox.texts.at(-1) },
    })
    const { totpURI } = await ada.setUpTotp()
    await proveSession(app.auth, ada.browser)
    await ada.browser.call('/api-key/create', { body: { name: 'ci' } })
    const laptop = app.device()
    vi.advanceTimersByTime(60_000)
    await app.signInOn(laptop, ada.email)
    await laptop.call('/two-factor/verify', {
      body: { code: await codeFor(totpURI), trustDevice: true },
    })
    const before = await rowsNaming(app.auth, ada.id)

    // Act
    const deleted = await ada.browser.call('/delete-user', { body: {} })

    // Assert
    const tables = new Set(before.map((row) => row.slice(0, row.indexOf(':'))))
    expect([...tables]).toEqual(
      expect.arrayContaining(['user', 'twoFactor', 'trustedDevice', 'riskEvent', 'apiKey']),
    )
    expect(deleted.status).toBe(200)
    expect(await rowsNaming(app.auth, ada.id)).toEqual([])
  })
})

describe.each(ORDERS)('a directory with risk checks and API keys, %s', (order) => {
  it('lets a new hire in once, and shuts everything when the directory turns them off', async () => {
    // Arrange
    const more: AuthPlugin[] = [riskChecks(), twoFactor(), apiKey(), auditLog()]
    const app = scimAuth({}, {}, order === 'reversed' ? more.reverse() : more)
    const acme = await app.setUp()
    await app.connect(acme.organizationId, 'acme')
    const email = 'bob@acme.com'
    const made = await app.call(acme.token, '/Users', 'POST', app.oktaUser(email))
    const id = String(made.data.id)
    const profile = { sub: `okta-${email}`, email, email_verified: true, name: 'Bob' }

    // Act
    const first = await app.signInAs(profile as never)
    const keys = app.auth.api as unknown as {
      issueApiKey: (input: { body: object }) => Promise<{ key: string }>
      verifyApiKey: (input: { body: object }) => Promise<{ valid: boolean }>
    }
    const { key } = await keys.issueApiKey({ body: { userId: id, name: 'bot' } })
    const inactive = app.oktaUser(email, { active: false })
    await app.call(acme.token, `/Users/${id}`, 'PUT', inactive)
    const later = await app.signInAs(profile as never)

    // Assert
    expect(first.browser.has('session_token')).toBe(true)
    expect(later.browser.has('session_token')).toBe(false)
    expect(await app.sessionsOf(id)).toEqual([])
    expect((await keys.verifyApiKey({ body: { key } })).valid).toBe(false)
  })
})

describe('the order of privacy and the audit log', () => {
  it('is checked at start-up', () => {
    // Act and Assert
    expect(() => pluginAuth([privacy(), auditLog()])).toThrowError(
      expect.objectContaining({ code: 'INVALID_OPTIONS' }),
    )
    expect(() => pluginAuth([auditLog(), privacy()])).not.toThrow()
  })
})
