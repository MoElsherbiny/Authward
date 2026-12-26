import { isAuthwardError } from '@authward/core'
import { ITEM, item, suiteSetup } from '@authward/test-utils'
import { describe, expect, it } from 'vitest'
import { memoryAdapter } from './memory-adapter'

async function seeded() {
  const adapter = memoryAdapter()
  for (const [id, age] of [
    ['a', 30],
    ['b', 10],
    ['c', 20],
  ] as const) {
    await adapter.create({ model: 'user', data: { id, age } })
  }
  return adapter
}

describe('memoryAdapter', () => {
  it('creates rows and gives them an id when none is passed', async () => {
    // Arrange
    const adapter = memoryAdapter()

    // Act
    const row = await adapter.create({ model: 'user', data: { name: 'Ada' } })

    // Assert
    expect(typeof row.id).toBe('string')
    expect(await adapter.count({ model: 'user' })).toBe(1)
  })

  it('copies rows in and out so stored data cannot change by accident', async () => {
    // Arrange
    const adapter = memoryAdapter()
    const data = { id: 'x', tags: ['a'] }
    const created = await adapter.create({ model: 'user', data })

    // Act
    data.tags.push('b')
    ;(created.tags as string[]).push('c')
    const found = await adapter.findOne({ model: 'user', where: [{ field: 'id', value: 'x' }] })

    // Assert
    expect(found?.tags).toEqual(['a'])
  })

  it('sorts, offsets and limits findMany', async () => {
    // Arrange
    const adapter = await seeded()

    // Act
    const page = await adapter.findMany({
      model: 'user',
      sortBy: { field: 'age', direction: 'desc' },
      offset: 1,
      limit: 1,
    })
    const ascending = await adapter.findMany({
      model: 'user',
      sortBy: { field: 'age', direction: 'asc' },
    })

    // Assert
    expect(page.map((row) => row.id)).toEqual(['c'])
    expect(ascending.map((row) => row.id)).toEqual(['b', 'c', 'a'])
  })

  it('updates one or many rows', async () => {
    // Arrange
    const adapter = await seeded()

    // Act
    const one = await adapter.update({
      model: 'user',
      where: [{ field: 'id', value: 'a' }],
      update: { age: 31 },
    })
    const missing = await adapter.update({
      model: 'user',
      where: [{ field: 'id', value: 'z' }],
      update: { age: 1 },
    })
    const many = await adapter.updateMany({
      model: 'user',
      where: [{ field: 'age', value: 25, operator: 'lt' }],
      update: { young: true },
    })

    // Assert
    expect(one?.age).toBe(31)
    expect(missing).toBeNull()
    expect(many).toBe(2)
  })

  it('deletes one or many rows', async () => {
    // Arrange
    const adapter = await seeded()

    // Act
    await adapter.delete({ model: 'user', where: [{ field: 'id', value: 'a' }] })
    await adapter.delete({ model: 'user', where: [{ field: 'id', value: 'z' }] })
    const removed = await adapter.deleteMany({
      model: 'user',
      where: [{ field: 'age', value: 15, operator: 'gt' }],
    })

    // Assert
    expect(removed).toBe(1)
    expect(adapter.dump().user?.map((row) => row.id)).toEqual(['b'])
  })

  it('rolls a failed transaction back', async () => {
    // Arrange
    const adapter = await seeded()

    // Act
    const failed = adapter.transaction?.(async (tx) => {
      await tx.deleteMany({ model: 'user', where: [] })
      throw new Error('stop')
    })

    // Assert
    await expect(failed).rejects.toThrow('stop')
    expect(await adapter.count({ model: 'user' })).toBe(3)
  })

  it('keeps a successful transaction and starts from initial rows', async () => {
    // Arrange
    const adapter = memoryAdapter({ initial: { user: [{ id: 'seed' }] } })

    // Act
    const result = await adapter.transaction?.(async (tx) =>
      tx.create({ model: 'user', data: { id: 'new' } }),
    )

    // Assert
    expect(result?.id).toBe('new')
    expect(await adapter.count({ model: 'user' })).toBe(2)
  })

  it('validates table and column names after setup is called', async () => {
    // Arrange
    const adapter = memoryAdapter()
    adapter.setup?.(suiteSetup('string'))

    // Act & Assert
    const unknownTable = await adapter
      .create({ model: 'ghost', data: { label: 'x' } })
      .catch((e: unknown) => e)
    const unknownCreate = await adapter
      .create({ model: ITEM, data: { ...item(), bogus: 1 } })
      .catch((e: unknown) => e)
    const unknownWhere = await adapter
      .findOne({ model: ITEM, where: [{ field: 'bogus', value: 1 }] })
      .catch((e: unknown) => e)
    const unknownSort = await adapter
      .findMany({ model: ITEM, sortBy: { field: 'bogus', direction: 'asc' } })
      .catch((e: unknown) => e)
    const unknownUpdate = await adapter
      .update({ model: ITEM, where: [], update: { bogus: 1 } })
      .catch((e: unknown) => e)

    for (const error of [unknownTable, unknownCreate, unknownWhere, unknownSort, unknownUpdate]) {
      expect(isAuthwardError(error) && error.code).toBe('INTERNAL_ERROR')
    }
  })
})

describe('memoryAdapter transactions', () => {
  it('runs them one after another, so a failed one undoes only its own writes', async () => {
    // Arrange
    const adapter = memoryAdapter()
    const add = (id: string, fail: boolean) =>
      adapter.transaction?.(async (tx) => {
        await tx.create({ model: 'user', data: { id } })
        await new Promise((resolve) => setTimeout(resolve, 5))
        if (fail) throw new Error('stop')
      })

    // Act
    await Promise.allSettled([add('a', true), add('b', false), add('c', true)])

    // Assert
    expect(adapter.dump().user?.map((row) => row.id)).toEqual(['b'])
  })

  it('runs a transaction inside another without waiting for itself', async () => {
    // Arrange
    const adapter = memoryAdapter()

    // Act
    await adapter.transaction?.(async (tx) => {
      await tx.transaction?.((inner) => inner.create({ model: 'user', data: { id: 'x' } }))
    })

    // Assert
    expect(await adapter.count({ model: 'user' })).toBe(1)
  })
})
