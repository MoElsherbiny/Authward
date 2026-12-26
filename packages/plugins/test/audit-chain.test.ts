import { memoryAdapter } from '@authward/memory'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eraseAuditUser } from '../src/audit-log/erase'
import { auditLog } from '../src/audit-log/plugin'
import type { AuditEvent } from '../src/audit-log/types'
import { Browser, pluginAuth, signedUp, signIn } from './fixtures/harness'

const DAY = 86_400_000
const OLD_SECRET = 'r3T8yU1iO6pA9sD2fG5hJ0kL4zX7cV1bN8mQ'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

/** Signs up, then fails two sign-ins: three rows, each pointing to the one before. */
async function threeEvents(auth: Parameters<typeof signedUp>[0]) {
  await signedUp(auth)
  for (const _ of [1, 2]) {
    vi.advanceTimersByTime(1_000)
    await signIn(new Browser(auth), 'wrong password')
  }
}

async function rows(auth: ReturnType<typeof pluginAuth>['auth']) {
  const context = await auth.$context
  const list = await context.store.findMany<AuditEvent & Record<string, unknown>>('auditEvent', {
    sortBy: { field: 'createdAt', direction: 'asc' },
  })
  return { context, list }
}

describe('tamper-evident audit log', () => {
  it('verifies an untouched log and returns a checkpoint', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    await threeEvents(auth)

    // Act
    const result = await auth.api.verifyAuditLog()

    // Assert
    expect(result).toMatchObject({ valid: true, checked: 3, erased: 0, problems: [] })
    expect(result.checkpoint).toMatch(/^[\w-]{20,}$/)
  })

  it('finds a row whose content was changed in the database', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    await threeEvents(auth)
    const { context, list } = await rows(auth)
    const target = list[1]?.id ?? ''
    await context.store.update('auditEvent', [{ field: 'id', value: target }], {
      type: 'sign-in.succeeded',
    })

    // Act
    const result = await auth.api.verifyAuditLog()

    // Assert
    expect(result.valid).toBe(false)
    expect(result.problems).toEqual([{ id: target, kind: 'edited' }])
  })

  it('finds a row changed to point somewhere else or to expire sooner', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    await threeEvents(auth)
    const { context, list } = await rows(auth)
    const target = list[2]?.id ?? ''
    await context.store.update('auditEvent', [{ field: 'id', value: target }], {
      expiresAt: new Date(Date.now() - DAY),
    })

    // Act
    const result = await auth.api.verifyAuditLog()

    // Assert
    expect(result.problems).toEqual([{ id: target, kind: 'edited' }])
  })

  it('finds a row deleted from the middle of the log', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    await threeEvents(auth)
    const { context, list } = await rows(auth)
    await context.store.delete('auditEvent', [{ field: 'id', value: list[1]?.id ?? '' }])

    // Act
    const result = await auth.api.verifyAuditLog()

    // Assert
    expect(result.valid).toBe(false)
    expect(result.problems).toEqual([{ id: list[2]?.id, kind: 'missing-previous' }])
  })

  it('finds a signed row copied into the log again', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    await threeEvents(auth)
    const { context, list } = await rows(auth)
    const { id: _, ...copy } = list[1] ?? {}
    const pasted = await context.store.create<AuditEvent & Record<string, unknown>>(
      'auditEvent',
      // Rows of the same moment are read in id order, so this id makes the copy come second.
      { ...copy, id: 'zzzz-copy' },
    )

    // Act
    const result = await auth.api.verifyAuditLog()

    // Assert
    expect([list[1]?.id, pasted?.id]).toContain(result.problems[0]?.id)
    expect(result.problems.map((problem) => problem.kind)).toEqual(['duplicate'])
  })

  it('finds unsigned rows, whatever their date', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    await threeEvents(auth)
    const { context } = await rows(auth)
    const forged: string[] = []
    for (const offset of [-DAY, 1_000]) {
      const row = await context.store.create<{ id: string }>('auditEvent', {
        type: 'admin.user-unbanned',
        createdAt: new Date(Date.now() + offset),
        expiresAt: new Date(Date.now() + DAY),
      })
      forged.push(row?.id ?? '')
    }

    // Act
    const result = await auth.api.verifyAuditLog()

    // Assert
    expect(result.valid).toBe(false)
    expect(result.problems.map((problem) => problem.kind)).toEqual(['unsigned', 'unsigned'])
    expect(result.problems.map((problem) => problem.id).sort()).toEqual(forged.sort())
  })

  it('accepts a missing row that had already expired under the retention rules', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog({ retention: { 'user.*': 1 } })])
    await signedUp(auth)
    vi.advanceTimersByTime(2 * DAY)
    await signIn(new Browser(auth), 'wrong password')

    // Act
    const page = await auth.api.queryAuditEvents({ query: {} })
    const result = await auth.api.verifyAuditLog()

    // Assert
    expect(page.events.map((event) => event.type)).toEqual(['sign-in.failed'])
    expect(result).toMatchObject({ valid: true, checked: 1 })
  })

  it('still verifies after a data request erases a user, and says how many rows', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    await threeEvents(auth)
    const { context, list } = await rows(auth)
    const userId = String(list[0]?.userId)

    // Act
    const changed = await eraseAuditUser(context, userId)
    const result = await auth.api.verifyAuditLog()
    const left = await auth.api.queryAuditEvents({ query: { userId } })

    // Assert
    expect(changed).toBeGreaterThan(0)
    expect(left.total).toBe(0)
    expect(result).toMatchObject({ valid: true, erased: changed })
  })

  it('finds personal fields put back or changed on an erased row', async () => {
    // Arrange
    const { auth } = pluginAuth([auditLog()])
    await threeEvents(auth)
    const { context, list } = await rows(auth)
    await eraseAuditUser(context, String(list[0]?.userId))
    await context.store.update('auditEvent', [{ field: 'id', value: list[0]?.id ?? '' }], {
      userId: 'someone-else',
    })

    // Act
    const result = await auth.api.verifyAuditLog()

    // Assert
    expect(result.problems).toEqual([{ id: list[0]?.id, kind: 'edited' }])
  })

  it('verifies rows signed with a retired secret', async () => {
    // Arrange
    const database = memoryAdapter()
    const before = pluginAuth([auditLog()], { database, secret: OLD_SECRET })
    await threeEvents(before.auth)
    const after = pluginAuth([auditLog()], { database, previousSecrets: [OLD_SECRET] })
    await signIn(new Browser(after.auth), 'wrong password')

    // Act
    const result = await after.auth.api.verifyAuditLog()

    // Assert
    expect(result).toMatchObject({ valid: true, checked: 4 })
  })

  it('refuses rows signed with a secret it does not know', async () => {
    // Arrange
    const database = memoryAdapter()
    await threeEvents(pluginAuth([auditLog()], { database, secret: OLD_SECRET }).auth)
    const stranger = pluginAuth([auditLog()], { database })

    // Act
    const result = await stranger.auth.api.verifyAuditLog()

    // Assert
    expect(result.problems.map((problem) => problem.kind)).toEqual([
      'edited',
      'edited',
      'edited',
      'head-edited',
    ])
  })

  it('accepts several servers writing at once, each keeping its own chain', async () => {
    // Arrange
    const database = memoryAdapter()
    const one = pluginAuth([auditLog()], { database }).auth
    const two = pluginAuth([auditLog()], { database }).auth
    await signedUp(one)

    // Act
    await Promise.all(
      [1, 2, 3].flatMap(() => [one, two].map((auth) => signIn(new Browser(auth), 'x'))),
    )
    const result = await one.api.verifyAuditLog()

    // Assert
    expect(result).toMatchObject({ valid: true, checked: 7, problems: [] })
  })
})
