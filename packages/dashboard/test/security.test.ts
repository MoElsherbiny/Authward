import { AuthwardError } from '@authward/core'
import { admin, adminAccessControl, adminUserRole, plainUserRole } from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { sameOrigin } from '../src/csrf'
import { resolveDashboard } from '../src/options'
import { BASE, setup } from './fixtures'

type EnvHolder = { process?: { env?: Record<string, string | undefined> } }

function getEnv(): Record<string, string | undefined> {
  const holder = globalThis as EnvHolder
  holder.process ??= { env: {} }
  holder.process.env ??= {}
  return holder.process.env
}

describe('sameOrigin pinning', () => {
  it('pins to baseURL origin when configured and falls back to request.url only when unset', () => {
    const spoofed = new Request('https://evil.test/auth-admin/actions/ban', {
      method: 'POST',
      headers: { origin: 'https://evil.test' },
    })
    const proxied = new Request('http://internal:3000/auth-admin/actions/ban', {
      method: 'POST',
      headers: { origin: 'https://app.example.com' },
    })

    expect(sameOrigin(spoofed, 'https://app.example.com')).toBe(false)
    expect(sameOrigin(proxied, 'https://app.example.com')).toBe(true)
    expect(sameOrigin(spoofed, undefined)).toBe(true)
  })
})

describe('global sessionsPage role hierarchy', () => {
  it('hides sessions of higher-privileged roles and adminUserIds from lower roles', async () => {
    const support = adminAccessControl.newRole({
      user: ['list', 'get'],
      session: ['list'],
    })
    const roles = { admin: adminUserRole, user: plainUserRole, support }
    const app = setup({ stepUpWithin: false }, [admin({ roles })])
    const supportUser = await app.person('Support', 'support')
    const regularAdmin = await app.person('Chief', 'admin')
    const member = await app.person('Ada')

    // Support sees own session and Ada's, NEVER Chief's
    const supportView = await supportUser.browser.page('/sessions')
    expect(supportView.status).toBe(200)
    expect(supportView.html).toContain(member.email)
    expect(supportView.html).toContain(supportUser.email)
    expect(supportView.html).not.toContain(regularAdmin.email)

    // Full admin sees everyone in roles (not in adminUserIds)
    const adminView = await regularAdmin.browser.page('/sessions')
    expect(adminView.html).toContain(member.email)
    expect(adminView.html).toContain(supportUser.email)
    expect(adminView.html).toContain(regularAdmin.email)

    // Verify adminUserIds protection: regular admin cannot see an adminUserIds owner's session
    const ownerId = 'owner-super-id'
    const superApp = setup({ stepUpWithin: false }, [admin({ roles, adminUserIds: [ownerId] })])
    const superContext = await superApp.auth.$context
    await superContext.store.create('user', {
      id: ownerId,
      name: 'Super',
      email: 'super@example.com',
      emailVerified: true,
      role: 'user',
    })
    await superContext.store.create('session', {
      userId: ownerId,
      tokenHash: 'tok-super-hash',
      expiresAt: new Date(Date.now() + 3_600_000),
      ipAddress: '198.51.100.9',
    })
    const chief = await superApp.person('Chief', 'admin')
    const chiefView = await chief.browser.page('/sessions')
    expect(chiefView.html).not.toContain('super@example.com')
    expect(chiefView.html).not.toContain('198.51.100.9')
  })
})

describe('localPath, 500 headers, and production stepUp warning', () => {
  it.each([
    '/.//evil.test',
    '/a/..//evil.test',
    '/login\r\nX-Injected: 1',
    '/login\u0000',
    '/login\u007f',
    '/a//b',
  ])('rejects unsafe localPath %s', (bad) => {
    expect(() => resolveDashboard({ signInURL: bad })).toThrow(AuthwardError)
    expect(() => resolveDashboard({ afterSignOutURL: bad })).toThrow(AuthwardError)
  })

  it('attaches full security headers to 500 error responses', async () => {
    const { dashboard } = setup()
    const broken = new Request(`${BASE}/auth-admin`)
    Object.defineProperty(broken, 'url', { get: () => 'not a url' })

    const response = await dashboard.handler(broken)

    expect(response.status).toBe(500)
    expect(response.headers.get('content-security-policy')).toBe(
      "default-src 'none'; frame-ancestors 'none'",
    )
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('x-frame-options')).toBe('DENY')
    expect(response.headers.get('referrer-policy')).toBe('no-referrer')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin')
  })

  it('warns via context.logger.warn when stepUpWithin is false in production', async () => {
    const env = getEnv()
    const previous = env.NODE_ENV
    const warnings: string[] = []
    env.NODE_ENV = 'production'
    try {
      const { dashboard } = setup({ stepUpWithin: false }, [admin()], {
        logger: {
          level: 'warn',
          log: (level, message) => {
            if (level === 'warn') warnings.push(message)
          },
        },
      })
      await dashboard.handler(new Request(`${BASE}/auth-admin`))
      expect(warnings.some((msg) => msg.includes('stepUpWithin'))).toBe(true)
    } finally {
      if (previous === undefined) delete env.NODE_ENV
      else env.NODE_ENV = previous
    }
  })
})
