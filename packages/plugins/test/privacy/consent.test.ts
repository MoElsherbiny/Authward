import { describe, expect, it } from 'vitest'
import { resolvePrivacy } from '../../src/privacy/settings'
import { Browser, PASSWORD } from '../fixtures/harness'
import { CONSENTS, privacyAuth, rowsOf } from './fixture'

type Summary = { consents: { purpose: string; current: boolean }[]; missing: string[] }

describe('privacy consent', () => {
  it('refuses sign-up without the required consent', async () => {
    // Arrange
    const { auth } = privacyAuth()
    const browser = new Browser(auth)

    // Act
    const response = await browser.json<{ code: string }>('/sign-up/email', {
      body: { name: 'Bo', email: 'bo@example.com', password: PASSWORD, consent: ['marketing'] },
    })

    // Assert
    expect(response.status).toBe(400)
    expect(response.data.code).toBe('CONSENT_REQUIRED')
  })

  it('records sign-up consent with its version, IP and user agent', async () => {
    // Arrange
    const { auth, ada } = privacyAuth()

    // Act
    const { browser, id } = await ada(['terms', 'marketing', 'unknown'])
    const rows = await rowsOf(auth, 'consent', id)
    const summary = await browser.json<Summary>('/privacy/consents')
    const context = await auth.$context
    const user = await context.store.findOne<Record<string, unknown>>('user', [
      { field: 'id', value: id },
    ])

    // Assert
    expect(rows.map((row) => [row.purpose, row.version, row.granted]).sort()).toEqual([
      ['marketing', '1', true],
      ['terms', '2026-12', true],
    ])
    expect(rows[0]).toMatchObject({ ipAddress: '203.0.113.7', userAgent: 'TestAgent' })
    expect(summary.data.missing).toEqual([])
    expect(user?.pendingConsent ?? null).toBeNull()
    expect(user?.lastActiveAt).toBeInstanceOf(Date)
  })

  it('ignores pendingConsent sent by a client', async () => {
    // Arrange
    const { auth } = privacyAuth({ consents: { marketing: CONSENTS.marketing } })
    const browser = new Browser(auth)
    const forged = { pendingConsent: ['marketing'] }

    // Act
    const signUp = await browser.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Bo', email: 'bo@example.com', password: PASSWORD, ...forged },
    })
    await browser.call('/update-user', { body: { name: 'Bo B', ...forged } })

    // Assert
    expect(await rowsOf(auth, 'consent', signUp.data.user.id)).toEqual([])
  })

  it('refuses names every object inherits, and still records the real ones', async () => {
    // Arrange
    const { auth, ada } = privacyAuth()

    // Act
    const { browser, id } = await ada(['constructor', 'terms'])
    const answer = await browser.json<{ code: string }>('/privacy/consent', {
      body: { purpose: 'constructor', granted: true },
    })

    // Assert
    expect((await rowsOf(auth, 'consent', id)).map((row) => row.purpose)).toEqual(['terms'])
    expect([answer.status, answer.data.code]).toEqual([400, 'UNKNOWN_CONSENT'])
  })

  it('asks again after the version changes, and records the new answer', async () => {
    // Arrange
    const first = privacyAuth()
    const { browser } = await first.ada()
    const context = await first.auth.$context
    await context.store.updateMany('consent', [], { version: '2025-01' })

    // Act
    const stale = await browser.json<Summary>('/privacy/consents')
    await browser.call('/privacy/consent', { body: { purpose: 'terms', granted: true } })
    const fresh = await browser.json<Summary>('/privacy/consents')

    // Assert
    expect(stale.data.missing).toEqual(['terms'])
    expect(fresh.data.missing).toEqual([])
  })

  it('records a withdrawal, and refuses a purpose that is not configured', async () => {
    // Arrange
    const { ada } = privacyAuth()
    const { browser } = await ada(['terms', 'marketing'])

    // Act
    const withdrawn = await browser.json<Summary>('/privacy/consent', {
      body: { purpose: 'marketing', granted: false },
    })
    const unknown = await browser.json<{ code: string }>('/privacy/consent', {
      body: { purpose: 'tracking', granted: true },
    })

    // Assert
    const marketing = withdrawn.data.consents.find((state) => state.purpose === 'marketing')
    expect(marketing?.current).toBe(false)
    expect(unknown.status).toBe(400)
    expect(unknown.data.code).toBe('UNKNOWN_CONSENT')
  })

  it('refuses options it cannot use', () => {
    // Arrange
    const bad = [
      { inactiveUserDays: 5 },
      { inactiveUserDays: 90 },
      { inactiveUserDays: 90, inactiveNoticeDays: 0, sendInactiveNotice: false as const },
      { consents: { 'bad name!': { version: '1' } } },
      { consents: { terms: { version: '' } } },
    ]

    // Act
    const results = bad.map((options) => () => resolvePrivacy(options))

    // Assert
    for (const run of results) expect(run).toThrow(/Invalid option privacy/)
  })

  it('records sign-up consent under requireEmailVerification without letting hidden conflicts overwrite existing users', async () => {
    // Arrange
    const { auth } = privacyAuth(
      { consents: CONSENTS },
      {
        emailAndPassword: { enabled: true, requireEmailVerification: true },
        emailVerification: { sendVerificationEmail: () => undefined, sendOnSignUp: true },
      },
    )

    // Act
    await new Browser(auth).call('/sign-up/email', {
      body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD, consent: ['terms'] },
    })
    // Hidden conflict: someone submits the existing email with extra 'marketing' consent
    await new Browser(auth).call('/sign-up/email', {
      body: {
        name: 'Eve',
        email: 'ada@example.com',
        password: PASSWORD,
        consent: ['terms', 'marketing'],
      },
    })
    const { store } = await auth.$context
    const user = await store.findOne<{ id: string }>('user', [
      { field: 'email', value: 'ada@example.com' },
    ])
    const rows = user ? await rowsOf(auth, 'consent', user.id) : []

    // Assert
    expect(rows.map((r) => r.purpose)).toEqual(['terms'])
  })
})
