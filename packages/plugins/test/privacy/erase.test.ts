import { describe, expect, it } from 'vitest'
import { Browser, PASSWORD } from '../fixtures/harness'
import { privacyAuth, rowsOf } from './fixture'

const PLUGIN_MODELS = ['session', 'account', 'apiKey', 'consent'] as const

describe('privacy erasure', () => {
  it('deletes the user and every row with their id, and clears who from the audit log', async () => {
    // Arrange
    const { auth, ada } = privacyAuth()
    const { browser, id } = await ada()

    // Act
    const result = await auth.api.eraseUser({ body: { userId: id } })
    const after = await browser.call('/get-session')

    // Assert
    expect(result.deleted).toMatchObject({ user: 1, apiKey: 1, consent: 1, account: 1 })
    for (const model of PLUGIN_MODELS) expect(await rowsOf(auth, model, id)).toEqual([])
    expect(await after.json()).toBeNull()
    const context = await auth.$context
    const audit = await context.store.findMany<Record<string, unknown>>('auditEvent', {})
    const erased = audit.filter((row) => Boolean(row.erasedFields))
    expect(erased.map((row) => row.type)).toContain('user.erased')
    expect(JSON.stringify(audit)).not.toContain('203.0.113.7')
    expect((await auth.api.verifyAuditLog()).valid).toBe(true)
  })

  it('anonymizes: keeps a user row with nothing personal left', async () => {
    // Arrange
    const { auth, ada } = privacyAuth()
    const { id } = await ada()

    // Act
    const result = await auth.api.eraseUser({ body: { userId: id, mode: 'anonymize' } })
    const context = await auth.$context
    const user = await context.store.findOne<Record<string, unknown>>('user', [
      { field: 'id', value: id },
    ])

    // Assert
    expect(result.mode).toBe('anonymize')
    expect(user).toMatchObject({ name: 'Deleted user', email: `deleted-${id}@anonymized.invalid` })
    expect(user?.image ?? null).toBeNull()
    for (const model of PLUGIN_MODELS) expect(await rowsOf(auth, model, id)).toEqual([])
    const again = new Browser(auth)
    const signIn = await again.call('/sign-in/email', {
      body: { email: 'ada@example.com', password: PASSWORD },
    })
    expect(signIn.status).toBe(401)
  })

  it('cleans up plugin rows when a user deletes their own account', async () => {
    // Arrange
    const { auth, ada } = privacyAuth()
    const { browser, id } = await ada()

    // Act
    const response = await browser.call('/delete-user', { body: { password: PASSWORD } })

    // Assert
    expect(response.status).toBe(200)
    expect(await rowsOf(auth, 'apiKey', id)).toEqual([])
    expect(await rowsOf(auth, 'consent', id)).toEqual([])
  })
})
