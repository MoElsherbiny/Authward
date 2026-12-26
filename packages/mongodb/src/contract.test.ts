import { ITEM, suiteSetup } from '@authward/test-utils'
import type { Db } from 'mongodb'
import { describe, expect, it, vi } from 'vitest'
import { mongodbAdapter } from './mongodb-adapter'

function recordingDb() {
  const updateMany = vi.fn(async () => ({ matchedCount: 3 }))
  const createIndex = vi.fn(async () => 'name')
  const sort = vi.fn()
  const cursor = { sort, skip: () => cursor, limit: () => cursor, toArray: async () => [] }
  sort.mockImplementation(() => cursor)
  const collection = { updateMany, createIndex, find: () => cursor }
  const db = { collection: () => collection } as unknown as Db
  const adapter = mongodbAdapter(db)
  adapter.setup?.(suiteSetup('string'))
  return { adapter, updateMany, createIndex, sort }
}

describe('what the MongoDB adapter sends', () => {
  it('adds in one update, from null too, and keeps values from reading as fields', async () => {
    // Arrange
    const { adapter, updateMany } = recordingDb()

    // Act
    const changed = await adapter.increment?.({
      model: ITEM,
      where: [{ field: 'id', value: '1' }],
      field: 'tries',
      amount: 2,
      update: { note: '$label' },
    })

    // Assert
    expect(changed).toBe(3)
    expect(updateMany).toHaveBeenCalledWith(
      { _id: { $eq: '1' } },
      [
        {
          $set: { note: { $literal: '$label' }, tries: { $add: [{ $ifNull: ['$tries', 0] }, 2] } },
        },
      ],
      {},
    )
  })

  it('creates unique pairs, for documents that hold both values, and indexes on two fields', async () => {
    // Arrange
    const { adapter, createIndex } = recordingDb()

    // Act
    await adapter.findMany({ model: ITEM })

    // Assert
    expect(createIndex).toHaveBeenCalledWith(
      [
        ['realm', 1],
        ['slot', 1],
      ],
      {
        name: 'suite_item_realm_slot_key',
        unique: true,
        partialFilterExpression: { realm: { $type: 'string' }, slot: { $type: 'number' } },
      },
    )
    expect(createIndex).toHaveBeenCalledWith(
      [
        ['providerId', 1],
        ['accountId', 1],
      ],
      { name: 'account_providerId_accountId_key', unique: true },
    )
    expect(createIndex).toHaveBeenCalledWith(
      [
        ['active', 1],
        ['happened_at', 1],
      ],
      { name: 'suite_item_active_happened_at_idx' },
    )
  })

  it('sorts by id last', async () => {
    const { adapter, sort } = recordingDb()

    await adapter.findMany({ model: ITEM, sortBy: { field: 'score', direction: 'desc' } })
    await adapter.findMany({ model: ITEM, limit: 1 })

    expect(sort.mock.calls).toEqual([[{ score: -1, _id: 1 }], [{ _id: 1 }]])
  })
})
