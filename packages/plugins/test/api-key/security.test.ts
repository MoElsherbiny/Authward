import { afterEach, describe, expect, it, vi } from 'vitest'
import { admin, apiKey, organization } from '../../src/index'
import { apiKeyAuth } from '../fixtures/api-key'
import { Browser, PASSWORD, pluginAuth } from '../fixtures/harness'

afterEach(() => void vi.useRealTimers())

type Code = { code: string }
type Made = { key: string; apiKey: { id: string; expiresAt: string | null } }

const eq = (field: string, value: unknown) => [{ field, value }]

describe('apiKey security: rotation hardening', () => {
  it('refuses to rotate a key whose permissions are no longer grantable', async () => {
    // Arrange
    let allowDelete = true
    const { person } = apiKeyAuth({
      grantablePermissions: () => ({ project: allowDelete ? ['read', 'delete'] : ['read'] }),
    })
    const ada = await person('Ada')
    const made = await ada.browser.json<Made>('/api-key/create', {
      body: { name: 'CI', permissions: { project: ['delete'] } },
    })
    allowDelete = false

    // Act
    const rotated = await ada.browser.json<Code>('/api-key/rotate', {
      body: { keyId: made.data.apiKey.id },
    })

    // Assert
    expect(rotated.status).toBe(403)
    expect(rotated.data.code).toBe('API_KEY_PERMISSION_NOT_GRANTABLE')
  })

  it('refuses to rotate a server-issued key with non-grantable permissions', async () => {
    // Arrange
    const { auth, person } = apiKeyAuth({ grantablePermissions: { project: ['read'] } })
    const ada = await person('Ada')
    const issued = (await auth.api.issueApiKey({
      body: { userId: ada.id, name: 'Admin', permissions: { project: ['delete'] } },
    })) as Made

    // Act
    const rotated = await ada.browser.json<Code>('/api-key/rotate', {
      body: { keyId: issued.apiKey.id },
    })

    // Assert
    expect(rotated.status).toBe(403)
    expect(rotated.data.code).toBe('API_KEY_PERMISSION_NOT_GRANTABLE')
  })

  it('does not preserve endless expiry when allowNoExpiry is false', async () => {
    // Arrange
    const { auth, person } = apiKeyAuth({ allowNoExpiry: false, defaultExpiresIn: 3600 })
    const ada = await person('Ada')
    const made = await ada.browser.json<Made>('/api-key/create', { body: { name: 'CI' } })
    const { store } = await auth.$context
    await store.update('apiKey', eq('id', made.data.apiKey.id), { expiresAt: null })

    // Act
    const rotated = await ada.browser.json<Made>('/api-key/rotate', {
      body: { keyId: made.data.apiKey.id },
    })

    // Assert
    expect(rotated.status).toBe(200)
    expect(rotated.data.apiKey.expiresAt).not.toBeNull()
  })

  it('clamps gracePeriod so the old secret never outlives its original expiry', async () => {
    // Arrange
    const { auth, person } = apiKeyAuth(
      { defaultExpiresIn: 120, maxExpiresIn: 86_400 },
      { session: { freshAge: 86_400 } },
    )
    const ada = await person('Ada')
    const made = await ada.browser.json<Made>('/api-key/create', {
      body: { name: 'CI', expiresIn: 60 },
    })

    // Act: rotate with 3600s grace period on a key expiring in 60s
    const rotated = await ada.browser.json<Made>('/api-key/rotate', {
      body: { keyId: made.data.apiKey.id, gracePeriod: 3600, expiresIn: 3600 },
    })
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 65_000 })
    const oldAfterOriginalExpiry = await auth.api.verifyApiKey({ body: { key: made.data.key } })
    const nextValid = await auth.api.verifyApiKey({ body: { key: rotated.data.key } })

    // Assert
    expect(rotated.status).toBe(200)
    expect(oldAfterOriginalExpiry.valid).toBe(false)
    expect(nextValid.valid).toBe(true)
  })
})

describe('apiKey security: impersonation and quota concurrency', () => {
  it('blocks impersonation on /api-key/list and /api-key/get', async () => {
    // Arrange
    const { auth } = pluginAuth([apiKey(), admin({ stepUpWithin: false })])
    const signUp = async (name: string) => {
      const browser = new Browser(auth)
      const res = await browser.json<{ user: { id: string } }>('/sign-up/email', {
        body: { name, email: `${name.toLowerCase()}@example.com`, password: PASSWORD },
      })
      return { browser, id: res.data.user.id }
    }
    const boss = await signUp('Boss')
    const bob = await signUp('Bob')
    const { store } = await auth.$context
    await store.update('user', eq('id', boss.id), { role: 'admin' })
    const made = await bob.browser.json<Made>('/api-key/create', { body: { name: 'Secret' } })
    const imp = await boss.browser.json('/admin/impersonate-user', { body: { userId: bob.id } })
    expect(imp.status).toBe(200)

    // Act
    const listed = await boss.browser.json<Code>('/api-key/list')
    const got = await boss.browser.json<Code>(`/api-key/get?keyId=${made.data.apiKey.id}`)

    // Assert
    expect([listed.status, got.status]).toEqual([403, 403])
    expect([listed.data.code, got.data.code]).toEqual([
      'IMPERSONATION_FORBIDDEN',
      'IMPERSONATION_FORBIDDEN',
    ])
  })

  it('enforces maxKeysPerUser under concurrent create requests', async () => {
    // Arrange
    const { auth, person } = apiKeyAuth({ maxKeysPerUser: 1 })
    const ada = await person('Ada')

    // Act
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        ada.browser.json<Code>('/api-key/create', { body: { name: `k-${i}` } }),
      ),
    )
    const count = await (await auth.$context).store.count('apiKey', eq('userId', ada.id))

    // Assert
    expect(results.filter((r) => r.status === 200)).toHaveLength(1)
    expect(results.filter((r) => r.data.code === 'API_KEY_LIMIT_REACHED')).toHaveLength(4)
    expect(count).toBe(1)
  })

  it('enforces maxKeysPerOrganization under concurrent create requests', async () => {
    // Arrange
    const { auth } = pluginAuth([organization(), apiKey({ maxKeysPerOrganization: 1 })])
    const browser = new Browser(auth)
    await browser.json('/sign-up/email', {
      body: { name: 'Ada', email: 'ada@example.com', password: PASSWORD },
    })
    const org = await browser.json<{ organization: { id: string } }>('/organization/create', {
      body: { name: 'Acme', slug: 'acme' },
    })
    const organizationId = org.data.organization.id

    // Act
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        browser.json<Code>('/api-key/create', { body: { name: `org-${i}`, organizationId } }),
      ),
    )
    const count = await (await auth.$context).store.count(
      'apiKey',
      eq('organizationId', organizationId),
    )

    // Assert
    expect(results.filter((r) => r.status === 200)).toHaveLength(1)
    expect(results.filter((r) => r.data.code === 'API_KEY_LIMIT_REACHED')).toHaveLength(4)
    expect(count).toBe(1)
  })
})
