import {
  admin,
  adminAccessControl,
  adminUserRole,
  auditLog,
  plainUserRole,
} from '@authward/plugins'
import { describe, expect, it } from 'vitest'
import { exportLog, MAX_EXPORT_ROWS } from '../src/export'
import type { ServerApi } from '../src/server-api'
import { BASE, openAdmin, setup, tokenIn } from './fixtures'

describe('audit log export security', () => {
  it('rejects GET and HEAD on /audit-log/export and renders a POST form on /audit-log', async () => {
    const { boss, dashboard } = await openAdmin()
    const cookie = [...boss.browser.cookies].map(([k, v]) => `${k}=${v}`).join('; ')

    const getRes = await boss.browser.page('/audit-log/export')
    const headRes = await dashboard.handler(
      new Request(`${BASE}/auth-admin/audit-log/export`, { method: 'HEAD', headers: { cookie } }),
    )
    const auditPage = await boss.browser.page('/audit-log?type=user.created&userId=u-1')

    expect(getRes.status).toBe(404)
    expect(headRes.status).toBe(404)
    expect(auditPage.html).not.toContain('/audit-log/export')
    expect(auditPage.html).toContain('action="/auth-admin/actions/export-audit-log"')
    expect(auditPage.html).toContain('name="type" value="user.created"')
    expect(auditPage.html).toContain('name="userId" value="u-1"')
  })

  it('requires CSRF token, same-origin, permission, and includes full security headers', async () => {
    const support = adminAccessControl.newRole({ user: ['list', 'get'] })
    const app = setup({ stepUpWithin: false }, [
      admin({ roles: { admin: adminUserRole, user: plainUserRole, support } }),
      auditLog(),
    ])
    const boss = await app.person('Boss', 'admin')
    const junior = await app.person('Junior', 'support')
    const bossToken = tokenIn((await boss.browser.page()).html)
    const juniorToken = tokenIn((await junior.browser.page()).html)

    const noToken = await boss.browser.form('/actions/export-audit-log', {})
    const badOrigin = await boss.browser.form(
      '/actions/export-audit-log',
      { token: bossToken },
      { origin: 'https://evil.test' },
    )
    const denied = await junior.browser.form('/actions/export-audit-log', { token: juniorToken })
    const ok = await boss.browser.form('/actions/export-audit-log', {
      token: bossToken,
      type: 'user.*',
    })

    expect(noToken.headers.get('location')).toBe('/auth-admin?error=INVALID_FORM')
    expect(badOrigin.headers.get('location')).toBe('/auth-admin?error=INVALID_FORM')
    expect(denied.headers.get('location')).toBe(
      '/auth-admin/audit-log?error=ADMIN_PERMISSION_DENIED',
    )
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toContain('text/csv')
    expect(ok.headers.get('content-disposition')).toMatch(/^attachment; filename="audit-log-/)
    expect(ok.headers.get('x-frame-options')).toBe('DENY')
    expect(ok.headers.get('cross-origin-resource-policy')).toBe('same-origin')
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff')
    expect(ok.headers.get('referrer-policy')).toBe('no-referrer')
    expect(ok.headers.get('cache-control')).toBe('no-store')
    expect(ok.headers.get('content-security-policy')).toContain("frame-ancestors 'none'")
    expect(await ok.text()).toMatch(/^id,createdAt,type/)
  })

  it('enforces a per-admin rate limit on audit log export', async () => {
    const { boss, token } = await openAdmin()
    const statuses: number[] = []
    let limitedLocation: string | null = null

    for (let index = 0; index < 10; index += 1) {
      const response = await boss.browser.form('/actions/export-audit-log', { token })
      statuses.push(response.status)
      if (response.status === 303) {
        limitedLocation = response.headers.get('location')
        break
      }
      await response.text()
    }

    expect(statuses[0]).toBe(200)
    expect(limitedLocation).toBe('/auth-admin/audit-log?error=TOO_MANY_REQUESTS')
  })

  it('caps streamed audit export rows at MAX_EXPORT_ROWS and forwards cookies', async () => {
    const { auth, boss } = await openAdmin()
    const context = await auth.$context
    let calls = 0
    const server = {
      call: async <T>(name: string, input: Record<string, unknown>): Promise<T | null> => {
        if (name !== 'exportAuditEvents') return null
        calls += 1
        const query = input.query as { cursor?: string; limit?: number }
        const batch = Math.min(2500, query.limit ?? 2500)
        const lines = Array.from({ length: batch }, (_, i) => `id-${calls}-${i},2026-01-01,test`)
        const header = query.cursor ? '' : 'id,createdAt,type\n'
        return {
          data: `${header}${lines.join('\n')}\n`,
          count: batch,
          nextCursor: `2026-01-01T00:00:0${calls}.000Z`,
        } as T
      },
    } as unknown as ServerApi

    const response = await exportLog(
      {
        request: new Request(`${BASE}/auth-admin/actions/export-audit-log`, { method: 'POST' }),
        url: new URL(`${BASE}/auth-admin/actions/export-audit-log`),
        context,
        server,
        cookies: ['session=refreshed; Path=/'],
      },
      {
        id: boss.id,
        name: 'Boss',
        email: boss.email,
        sessionId: 's1',
        formToken: 't',
        permissions: new Set(['audit-log:read']),
      },
      new URLSearchParams(),
    )

    expect(response).not.toBeNull()
    expect(response?.headers.getSetCookie()).toContain('session=refreshed; Path=/')
    const csv = (await response?.text()) ?? ''
    const dataRows = csv.trim().split('\n').length - 1
    expect(dataRows).toBe(MAX_EXPORT_ROWS)
    expect(calls).toBe(4)
  })
})
