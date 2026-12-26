import { type OAuthProvider, seal } from '@authward/core'
import { describe, expect, it } from 'vitest'
import { admin } from '../../src/admin/plugin'
import { auditLog } from '../../src/audit-log/plugin'
import { privacy } from '../../src/privacy/plugin'
import { twoFactor } from '../../src/two-factor/plugin'
import { Browser, PASSWORD, pluginAuth, proveSession } from '../fixtures/harness'
import { CONSENTS } from './fixture'

describe('privacy anonymize hardening', () => {
  it('revokes OAuth grants, clears boolean/required fields, scrubs erasure PII, and blocks sign-in & impersonation', async () => {
    // Arrange
    const revoked: { token: string; hint: string }[] = []
    const provider: OAuthProvider = {
      id: 'mock',
      name: 'Mock',
      clientId: 'cid',
      endpoints: { authorization: 'https://id.test/auth', token: 'https://id.test/token' },
      defaultScopes: [],
      getProfile: async () => ({
        id: 'p1',
        email: 'ada@example.com',
        emailVerified: true,
        name: 'Ada',
        image: undefined,
        raw: {},
      }),
      revokeToken: async ({ token, hint }) => {
        revoked.push({ token, hint })
      },
    }
    const { auth, events } = pluginAuth(
      [auditLog(), twoFactor(), admin({ stepUpWithin: false }), privacy({ consents: CONSENTS })],
      {
        advanced: { ipAddressHeaders: ['x-real-ip'], generateId: 'uuid' },
        socialProviders: [provider],
        user: {
          additionalFields: {
            ssn: { type: 'string', required: true, defaultValue: '' },
          },
        },
      },
    )
    const boss = new Browser(auth, { 'x-real-ip': '10.0.0.1' })
    const ada = new Browser(auth, { 'x-real-ip': '203.0.113.7', 'user-agent': 'AdaUA' })
    const bossUp = await boss.json<{ user: { id: string } }>('/sign-up/email', {
      body: { name: 'Boss', email: 'boss@example.com', password: PASSWORD, consent: ['terms'] },
    })
    const adaUp = await ada.json<{ user: { id: string } }>('/sign-up/email', {
      body: {
        name: 'Ada',
        email: 'ada@example.com',
        password: PASSWORD,
        consent: ['terms'],
        ssn: '123-45-6789',
      },
    })
    const context = await auth.$context
    await context.store.update('user', [{ field: 'id', value: bossUp.data.user.id }], {
      role: 'admin',
    })
    await context.store.update('user', [{ field: 'id', value: adaUp.data.user.id }], {
      twoFactorEnabled: true,
      banned: true,
    })
    await context.store.create('account', {
      userId: adaUp.data.user.id,
      providerId: 'mock',
      accountId: 'p1',
      refreshToken: await seal(context, 'oauth-tokens', 'rt-secret-1'),
    })
    await proveSession(auth, boss)

    // Act
    await auth.api.eraseUser({ body: { userId: adaUp.data.user.id, mode: 'anonymize' } })
    const anonUser = await context.store.findOne<Record<string, unknown>>('user', [
      { field: 'id', value: adaUp.data.user.id },
    ])
    const impersonate = await boss.json<{ code?: string }>('/admin/impersonate-user', {
      body: { userId: adaUp.data.user.id },
    })
    // Even if an admin sets a password on an anonymized user, sign-in must still be blocked
    await boss.call('/admin/set-user-password', {
      body: { userId: adaUp.data.user.id, newPassword: 'reanimated password phrase' },
    })
    const signIn = await new Browser(auth).json<{ code?: string }>('/sign-in/email', {
      body: {
        email: `deleted-${adaUp.data.user.id}@anonymized.invalid`,
        password: 'reanimated password phrase',
      },
    })
    const erasedEvent = events.find((e) => e.type === 'user.erased')

    // Assert
    expect(revoked).toEqual([{ token: 'rt-secret-1', hint: 'refresh_token' }])
    expect(anonUser).toMatchObject({
      twoFactorEnabled: false,
      banned: false,
      emailVerified: false,
      ssn: '',
    })
    expect(impersonate.status).toBe(403)
    expect(impersonate.data.code).toBe('ADMIN_PERMISSION_DENIED')
    expect(signIn.status).toBe(403)
    expect(signIn.data.code).toBe('SIGN_IN_BLOCKED')
    expect(erasedEvent?.ipAddress).toBeNull()
    expect(erasedEvent?.userAgent).toBeNull()
  })
})
