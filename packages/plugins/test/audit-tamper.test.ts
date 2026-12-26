import { emitEvent } from '@authward/core'
import { memoryAdapter } from '@authward/memory'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eraseAuditUser } from '../src/audit-log/erase'
import { auditLog } from '../src/audit-log/plugin'
import { pluginAuth } from './fixtures/harness'

const DAY = 86_400_000
type Row = Record<string, unknown> & { id: string }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-20T10:00:00Z'))
})
afterEach(() => vi.useRealTimers())

/** A log with `count` events, one second apart unless `together`. */
async function logged(count: number, together = false) {
  const { auth } = pluginAuth([auditLog()])
  const context = await auth.$context
  for (let index = 0; index < count; index++) {
    if (!together) vi.advanceTimersByTime(1000)
    await emitEvent({ context }, { type: 'user.updated', userId: `u${index}`, actorId: 'boss' })
  }
  const { store } = context
  const all = () =>
    store.findMany<Row>('auditEvent', { sortBy: { field: 'createdAt', direction: 'asc' } })
  const kinds = async (checkpoint?: string) =>
    (await auth.api.verifyAuditLog({ query: { checkpoint } })).problems.map(({ kind }) => kind)
  return { auth, context, store, all, kinds }
}

describe('an audit log someone tampered with', () => {
  it('is not valid once every signature is stripped', async () => {
    // Arrange
    const { store, kinds } = await logged(2)
    await store.updateMany('auditEvent', [], { hash: null, piiDigest: null, prevHash: null })

    // Act
    const found = await kinds()

    // Assert
    expect(found).toEqual(['unsigned', 'unsigned', 'missing-newest'])
  })

  it('is not valid once the table is emptied, or its newest row deleted', async () => {
    // Arrange
    const emptied = await logged(3)
    const cut = await logged(3)
    await emptied.store.deleteMany('auditEvent', [])
    const newest = (await cut.all()).at(-1)
    await cut.store.deleteMany('auditEvent', [{ field: 'id', value: newest?.id }])

    // Act and assert
    expect(await emptied.kinds()).toEqual(['missing-newest'])
    expect(await cut.kinds()).toEqual(['missing-newest'])
  })

  it('finds a changed or deleted chain end', async () => {
    // Arrange
    const moved = await logged(3)
    const [first] = await moved.all()
    await moved.store.updateMany('auditHead', [], { hash: first?.hash })
    const gone = await logged(3)
    await gone.store.deleteMany('auditHead', [])

    // Act and assert
    expect(await moved.kinds()).toEqual(['head-edited'])
    expect(await gone.kinds()).toEqual(['heads-missing'])
  })

  it('needs the checkpoint to notice that both tables were emptied', async () => {
    // Arrange
    const { auth, store, kinds } = await logged(3)
    const { checkpoint } = await auth.api.verifyAuditLog({ query: {} })
    const untouched = await kinds(checkpoint)
    await store.deleteMany('auditEvent', [])
    await store.deleteMany('auditHead', [])

    // Act and assert
    expect(untouched).toEqual([])
    expect(await kinds()).toEqual([])
    expect(await kinds(checkpoint)).toEqual(['missing-checkpoint'])
    expect(await kinds('not a checkpoint')).toEqual(['missing-checkpoint'])
  })

  it('refuses an erasure the app did not sign', async () => {
    // Arrange
    const { store, all, kinds } = await logged(2)
    const [row] = await all()
    const mine = [{ field: 'id', value: row?.id }]
    const cleared = { userId: null, ipAddress: null, userAgent: null }

    // Act
    await store.updateMany('auditEvent', mine, { ...cleared, erasedFields: 'user,client' })
    const unsigned = await kinds()
    await store.updateMany('auditEvent', mine, { erasedAt: new Date(), erasureHash: 'made-up' })
    const forged = await kinds()

    // Assert
    expect(unsigned).toEqual(['edited'])
    expect(forged).toEqual(['edited'])
  })

  it('erases a person as the subject and as the one who acted, one after the other', async () => {
    // Arrange
    const { auth, context, all } = await logged(3)

    // Act
    const subject = await eraseAuditUser(context, 'u0')
    const actor = await eraseAuditUser(context, 'boss')
    const result = await auth.api.verifyAuditLog({ query: {} })

    // Assert
    expect([subject, actor]).toEqual([1, 3])
    expect(result).toMatchObject({ valid: true, erased: 3 })
    expect((await all()).map((row) => [row.userId, row.actorId])).toEqual([
      [null, null],
      ['u1', null],
      ['u2', null],
    ])
  })
})

describe('audit log chains', () => {
  it('carries on the chain of a server that stopped, instead of starting another', async () => {
    // Arrange
    const database = memoryAdapter()
    for (let restart = 0; restart < 4; restart++) {
      const { auth } = pluginAuth([auditLog()], { database })
      const context = await auth.$context
      await emitEvent({ context }, { type: 'user.updated', userId: 'u1' })
      vi.advanceTimersByTime(DAY / 24)
    }
    const { auth } = pluginAuth([auditLog()], { database })
    const { store } = await auth.$context

    // Act
    const result = await auth.api.verifyAuditLog({ query: {} })

    // Assert
    expect(result).toMatchObject({ valid: true, checked: 4 })
    expect(await store.count('auditHead')).toBe(1)
  })

  it('starts a branch when another server took its chain over', async () => {
    // Arrange
    const database = memoryAdapter()
    const servers = [1, 2].map(() => pluginAuth([auditLog()], { database }).auth)
    const write = async (index: number) => {
      const context = await servers[index]?.$context
      if (context) await emitEvent({ context }, { type: 'user.updated', userId: 'u1' })
      vi.advanceTimersByTime(DAY / 24)
    }

    // Act
    for (const index of [0, 1, 0, 1]) await write(index)
    const result = await servers[0]?.api.verifyAuditLog({ query: {} })

    // Assert
    expect(result).toMatchObject({ valid: true, checked: 4 })
  })

  it('verifies more events than one batch, all with the same time', {
    timeout: 60_000,
  }, async () => {
    // Arrange
    const { auth } = await logged(600, true)

    // Act
    const result = await auth.api.verifyAuditLog({ query: {} })

    // Assert
    expect(result).toMatchObject({ valid: true, checked: 600 })
  })
})
