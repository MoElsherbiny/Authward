import { isAuthwardError } from '@authward/core'
import { ITEM, item, suiteSetup } from '@authward/test-utils'
import type { Db } from 'mongodb'
import { describe, expect, it, vi } from 'vitest'
import { mongodbAdapter } from './mongodb-adapter'

function fakeMongoDb(options: { failFirstIndex?: boolean } = {}) {
  let indexAttempts = 0
  let shouldFail = options.failFirstIndex ?? false
  const findOne = vi.fn(async () => ({ _id: '1', ...item({ label: 'kept' }) }))
  const findOneAndUpdate = vi.fn(async () => null)
  const updateMany = vi.fn(async () => ({ matchedCount: 0 }))
  const countDocuments = vi.fn(async () => 2)
  const createIndex = vi.fn(async () => {
    indexAttempts += 1
    if (shouldFail) {
      shouldFail = false
      throw new Error('transient network error')
    }
    return 'idx'
  })
  const db = {
    collection: () => ({
      createIndex,
      findOne,
      findOneAndUpdate,
      updateMany,
      countDocuments,
    }),
  } as unknown as Db
  return {
    db,
    createIndex,
    findOne,
    findOneAndUpdate,
    updateMany,
    countDocuments,
    getIndexAttempts: () => indexAttempts,
  }
}

describe('mongodbAdapter', () => {
  it('refuses ids made by the database with INVALID_OPTIONS', () => {
    // Arrange
    const adapter = mongodbAdapter({} as Db)

    // Act
    let caught: unknown
    try {
      adapter.setup?.(suiteSetup('serial'))
    } catch (error) {
      caught = error
    }

    // Assert
    expect(isAuthwardError(caught) && caught.code).toBe('INVALID_OPTIONS')
    expect((caught as Error).message).toMatch(/no ids made by the database/)
  })

  it('clears the cached index promise on rejection so later calls retry', async () => {
    // Arrange
    const fake = fakeMongoDb({ failFirstIndex: true })
    const adapter = mongodbAdapter(fake.db)
    adapter.setup?.(suiteSetup('string'))

    // Act
    await expect(adapter.count({ model: ITEM })).rejects.toThrow('transient network error')
    const count = await adapter.count({ model: ITEM })

    // Assert
    expect(count).toBe(2)
    expect(fake.getIndexAttempts()).toBeGreaterThan(1)
  })

  it('guards empty changes in update and updateMany instead of sending empty $set', async () => {
    // Arrange
    const fake = fakeMongoDb()
    const adapter = mongodbAdapter(fake.db, { createIndexes: false })
    adapter.setup?.(suiteSetup('string'))

    // Act
    const updated = await adapter.update({
      model: ITEM,
      where: [{ field: 'id', value: '1' }],
      update: {},
    })
    const matched = await adapter.updateMany({
      model: ITEM,
      where: [],
      update: { id: 'ignored' },
    })

    // Assert
    expect(updated?.id).toBe('1')
    expect(matched).toBe(2)
    expect(fake.findOneAndUpdate).not.toHaveBeenCalled()
    expect(fake.updateMany).not.toHaveBeenCalled()
    expect(fake.findOne).toHaveBeenCalledTimes(1)
    expect(fake.countDocuments).toHaveBeenCalledTimes(1)
  })
})
