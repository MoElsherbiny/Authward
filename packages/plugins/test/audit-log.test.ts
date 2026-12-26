import { emitEvent } from '@authward/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { auditLog } from '../src/audit-log/plugin'
import type { AuditPage } from '../src/audit-log/types'
import { Browser, pluginAuth, signedUp, signIn } from './fixtures/harness'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

describe('audit log', () => {
  it('records security events and lets users read their own, newest first', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    const browser = await signedUp(auth, { 'user-agent': 'Chrome' })
    vi.advanceTimersByTime(1_000)
    await signIn(new Browser(auth), 'wrong password')

    // Act
    const page = await browser.json<AuditPage>('/audit-log/list')
    const failures = await browser.json<AuditPage>('/audit-log/list?type=sign-in.failed&limit=1')

    // Assert
    expect(page.data.events.map((e) => e.type)).toEqual(['sign-in.failed', 'user.created'])
    expect(page.data.events[1]).toMatchObject({ userAgent: 'Chrome', userId: expect.any(String) })
    expect(failures.data).toMatchObject({ total: 1, events: [{ type: 'sign-in.failed' }] })
  })

  it('needs a session to read the log over HTTP', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])

    // Act
    const response = await new Browser(auth).call('/audit-log/list')

    // Assert
    expect(response.status).toBe(401)
  })

  it('lets server code query any user and keeps those routes off HTTP', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    const browser = await signedUp(auth)
    const me = await browser.json<{ user: { id: string } }>('/get-session')

    // Act
    const page = await auth.api.queryAuditEvents({ query: { userId: me.data.user.id, limit: 50 } })
    const overHttp = await browser.call(`/audit-log/query?userId=${me.data.user.id}`)
    const range = await auth.api.queryAuditEvents({
      query: { from: new Date('2026-12-21T00:00:00Z') },
    })

    // Assert
    expect(page.total).toBe(1)
    expect(overHttp.status).toBe(404)
    expect(range.total).toBe(0)
  })

  it('exports CSV that a spreadsheet will not run as a formula', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    await signedUp(auth, { 'user-agent': '=HYPERLINK("http://evil.test")' })

    // Act
    const csv = await auth.api.exportAuditEvents({ query: { format: 'csv' } })
    const json = await auth.api.exportAuditEvents({ query: {} })

    // Assert
    expect(csv.contentType).toBe('text/csv')
    expect(csv.data.split('\n')[0]).toBe(
      'id,createdAt,type,userId,actorId,sessionId,ipAddress,userAgent,detail,expiresAt',
    )
    expect(csv.data).toContain(`"'=HYPERLINK(""http://evil.test"")"`)
    expect(JSON.parse(json.data)).toHaveLength(1)
  })

  it('keeps only the event types asked for', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog({ events: ['sign-in.failed'] })])
    await signedUp(auth)
    await signIn(new Browser(auth), 'wrong password')

    // Act
    const page = await auth.api.queryAuditEvents({ query: {} })

    // Assert
    expect(page.events.map((e) => e.type)).toEqual(['sign-in.failed'])
  })

  it('deletes events older than the retention period', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog({ retentionDays: 1 })])
    await signedUp(auth)
    vi.advanceTimersByTime(2 * 86_400_000)

    // Act
    await signIn(new Browser(auth), 'wrong password')
    const page = await auth.api.queryAuditEvents({ query: {} })

    // Assert
    expect(page.events.map((e) => e.type)).toEqual(['sign-in.failed'])
  })

  it('refuses a retention period that is not positive', () => {
    // Act and assert
    expect(() => auditLog({ retentionDays: 0 })).toThrow(/retentionDays/)
  })

  it('refuses retention rules that are not a type or a prefix', () => {
    // Act and assert
    expect(() => auditLog({ retention: { 'a*b': 5 } })).toThrow(/retention/)
    expect(() => auditLog({ retention: { 'admin.*': -1 } })).toThrow(/retention/)
  })

  it('sets each row to expire under the most specific rule', async () => {
    // Arrange
    const retention = { 'sign-in.*': 30, 'sign-in.failed': 7 }
    const { auth } = pluginAuth([auditLog({ retentionDays: 90, retention })])
    await signedUp(auth)
    vi.advanceTimersByTime(1_000)
    await signIn(new Browser(auth), 'wrong password')

    // Act
    const { events } = await auth.api.queryAuditEvents({ query: {} })

    // Assert
    const days = events.map(
      (e) => ((e.expiresAt?.getTime() ?? 0) - e.createdAt.getTime()) / 86_400_000,
    )
    expect(days).toEqual([7, 90])
  })

  it('searches by type prefix, IP address and actor', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    await signedUp(auth, { 'x-real-ip': '203.0.113.9' })
    await signIn(new Browser(auth), 'wrong password')

    // Act
    const signIns = await auth.api.queryAuditEvents({ query: { type: 'sign-in.*' } })
    const byIp = await auth.api.queryAuditEvents({ query: { ipAddress: '203.0.113.9' } })
    const byActor = await auth.api.queryAuditEvents({ query: { actorId: 'nobody' } })

    // Assert
    expect(signIns.events.map((e) => e.type)).toEqual(['sign-in.failed'])
    expect(byIp.events.map((e) => e.type)).toEqual(['user.created'])
    expect(byActor.total).toBe(0)
  })

  it('exports JSON lines for a SIEM and forwards each stored event', async () => {
    // Arrange
    const forwarded: string[] = []
    const forward = (event: { type: string }) => void forwarded.push(event.type)
    const { auth } = pluginAuth([auditLog({ forward })])
    await signedUp(auth)
    vi.advanceTimersByTime(1_000)
    await signIn(new Browser(auth), 'wrong password')

    // Act
    const lines = await auth.api.exportAuditEvents({ query: { format: 'ndjson' } })

    // Assert
    expect(lines.contentType).toBe('application/x-ndjson')
    expect(
      lines.data
        .trimEnd()
        .split('\n')
        .map((line) => JSON.parse(line).type),
    ).toEqual(['sign-in.failed', 'user.created'])
    expect(forwarded).toEqual(['user.created', 'sign-in.failed'])
  })

  it('keeps the stored row when forwarding fails', async () => {
    // Arrange
    const forward = () => Promise.reject(new Error('SIEM down'))
    const { auth } = pluginAuth([auditLog({ forward })])

    // Act
    await signedUp(auth)
    const page = await auth.api.queryAuditEvents({ query: {} })

    // Assert
    expect(page.total).toBe(1)
  })

  it('masks secrets and email addresses in event detail before storing it', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    const context = await auth.$context

    // Act
    await emitEvent(
      { context },
      {
        type: 'user.updated',
        userId: 'u1',
        detail: { email: 'grace@example.com', token: 'abc123' },
      },
    )
    const { events } = await auth.api.queryAuditEvents({ query: {} })

    // Assert
    expect(JSON.stringify(events)).not.toMatch(/grace@|abc123/)
  })
})
