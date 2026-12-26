import { emitEvent } from '@authward/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { auditLog } from '../src/audit-log/plugin'
import { readAuditEvents } from '../src/audit-log/store'
import { pluginAuth, signedUp } from './fixtures/harness'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

async function logged(count: number) {
  const { auth } = pluginAuth([auditLog()])
  const context = await auth.$context
  for (let index = 0; index < count; index++) {
    // Groups of seven share a time, as events of one request do.
    if (index % 7 === 0) vi.advanceTimersByTime(1000)
    await context.store.create('auditEvent', {
      type: 'user.updated',
      userId: `u${index}`,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 86_400_000),
    })
  }
  return { auth, context }
}

describe('exporting the audit log', () => {
  it('returns every event of a busy day in one call', async () => {
    // Arrange
    const { auth } = await logged(1500)

    // Act
    const result = await auth.api.exportAuditEvents({ query: { format: 'ndjson' } })

    // Assert
    expect(result).toMatchObject({ count: 1500, nextCursor: null })
    const users = result.data
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line).userId)
    expect(new Set(users).size).toBe(1500)
  })

  it('says when there is more, and goes on without gaps while events arrive', async () => {
    // Arrange
    const { auth, context } = await logged(100)
    const files: string[] = []
    let cursor: string | undefined

    // Act
    do {
      const part = await auth.api.exportAuditEvents({ query: { format: 'csv', limit: 10, cursor } })
      files.push(part.data)
      cursor = part.nextCursor ?? undefined
      vi.advanceTimersByTime(1000)
      await emitEvent({ context }, { type: 'user.updated', userId: 'late' })
    } while (cursor)

    // Assert
    const lines = files.join('').trimEnd().split('\n')
    expect(files.length).toBeGreaterThan(5)
    expect(lines[0]).toMatch(/^id,createdAt/)
    expect(lines).toHaveLength(101)
    expect(new Set(lines).size).toBe(101)
  })

  it('streams every event to server code', async () => {
    // Arrange
    const { context } = await logged(1100)
    let total = 0

    // Act
    for await (const events of readAuditEvents(context, { type: 'user.*' })) total += events.length

    // Assert
    expect(total).toBe(1100)
  })
})

describe('forwarding audit events', () => {
  it('does not hold up sign-up while the receiver hangs', async () => {
    // Arrange
    const forward = vi.fn(() => new Promise<void>(() => undefined))
    const { auth } = pluginAuth([auditLog({ forward, forwardTimeout: 100 })])

    // Act
    const browser = await signedUp(auth)
    const session = await browser.json<{ user: { name: string } }>('/get-session')

    // Assert
    expect(session.data.user.name).toBe('Ada')
    expect(forward).toHaveBeenCalledTimes(1)
  })

  it('gives a hanging call up, logs it, and goes on forwarding', { timeout: 60_000 }, async () => {
    // Arrange
    const errors: string[] = []
    const forward = vi.fn(() => new Promise<void>(() => undefined))
    const { auth } = pluginAuth([auditLog({ forward, forwardTimeout: 100 })], {
      logger: {
        log: (_level, message, data) => void errors.push(`${message} ${JSON.stringify(data)}`),
      },
    })
    const context = await auth.$context

    // Act
    for (let index = 0; index < 250; index++)
      await emitEvent({ context }, { type: 'user.updated', userId: 'u1' })
    const whileBehind = forward.mock.calls.length
    await vi.waitFor(() => expect(errors.join()).toContain('no answer within 100 ms'))
    await new Promise((resolve) => setTimeout(resolve, 150))
    await emitEvent({ context }, { type: 'user.updated', userId: 'u1' })

    // Assert
    expect(whileBehind).toBeLessThanOrEqual(250)
    expect(forward.mock.calls.length).toBeGreaterThan(whileBehind)
  })

  it('refuses a timeout that is out of range', () => {
    // Act and assert
    expect(() => auditLog({ forwardTimeout: 5 })).toThrow(/forwardTimeout/)
  })
})
