import { ITEM, item, suiteSetup } from '@authward/test-utils'
import type { Db, MongoClient } from 'mongodb'
import { describe, expect, it, vi } from 'vitest'
import { mongodbAdapter } from './mongodb-adapter'

/** Records what the driver is asked to do. The real server runs in test/mongodb.test.ts. */
function recorder() {
  const insertOne = vi.fn(async () => ({}))
  const updateMany = vi.fn(async () => ({ matchedCount: 1 }))
  const deleteOne = vi.fn(async () => ({}))
  const deleteMany = vi.fn(async () => ({ deletedCount: 3 }))
  const session = {
    withTransaction: vi.fn((run: () => Promise<unknown>) => run()),
    endSession: vi.fn(async () => undefined),
  }
  const db = {
    collection: () => ({ insertOne, updateMany, deleteOne, deleteMany }),
  } as unknown as Db
  const client = { startSession: () => session } as unknown as MongoClient
  const adapter = mongodbAdapter(db, { client, createIndexes: false })
  adapter.setup?.(suiteSetup('string'))
  return { adapter, session, insertOne, updateMany, deleteOne, deleteMany }
}

const where = [{ field: 'id', value: '1' }] as const

describe('mongodbAdapter transactions', () => {
  it('runs every write of a transaction in its session', async () => {
    // Arrange
    const { adapter, session, insertOne, deleteOne, deleteMany } = recorder()

    // Act
    const deleted = await adapter.transaction?.(async (tx) => {
      await tx.create({ model: ITEM, data: item({ label: 'one' }) })
      await tx.delete({ model: ITEM, where })
      return tx.deleteMany({ model: ITEM, where: [] })
    })

    // Assert
    expect(deleted).toBe(3)
    expect(insertOne).toHaveBeenCalledWith(expect.anything(), { session })
    expect(deleteOne).toHaveBeenCalledWith(expect.anything(), { session })
    expect(deleteMany).toHaveBeenCalledWith(expect.anything(), { session })
    expect(session.endSession).toHaveBeenCalledTimes(1)
  })

  it('closes the session and passes the error on when the work fails', async () => {
    // Arrange
    const { adapter, session } = recorder()

    // Act
    const result = adapter.transaction?.(() => Promise.reject(new Error('work failed')))

    // Assert
    await expect(result).rejects.toThrow('work failed')
    expect(session.endSession).toHaveBeenCalledTimes(1)
  })

  it('sends text that looks like a field path as plain text when it counts up', async () => {
    // Arrange
    const { adapter, updateMany } = recorder()

    // Act
    await adapter.increment?.({
      model: ITEM,
      where,
      field: 'count',
      amount: 1,
      update: { label: '$secret' },
    })

    // Assert
    const [, pipeline] = updateMany.mock.calls[0] as unknown as [unknown, unknown]
    expect(pipeline).toEqual([
      {
        $set: {
          label: { $literal: '$secret' },
          count: { $add: [{ $ifNull: ['$count', 0] }, 1] },
        },
      },
    ])
  })
})
