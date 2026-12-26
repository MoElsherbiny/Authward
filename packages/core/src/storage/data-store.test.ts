import { describe, expect, it, vi } from 'vitest'
import { fakeAdapter } from '../../test/fixtures/fake-adapter'
import { coreSchema } from '../domain/schema'
import type { DatabaseHooks } from '../services/hooks'
import type { Adapter } from './adapter'
import { createDataStore } from './data-store'

const NOW = new Date('2026-01-01T00:00:00Z')

type FakeAdapter = ReturnType<typeof fakeAdapter>

function setup(hooks: DatabaseHooks = {}, adapter: FakeAdapter = fakeAdapter()) {
  const schema = {
    ...coreSchema,
    user: { ...coreSchema.user, modelName: 'users' },
  } as typeof coreSchema
  let next = 0
  const store = createDataStore({
    adapter,
    schema,
    hooks,
    generateId: () => `id${++next}`,
    now: () => NOW,
  })
  return { store, adapter }
}

describe('createDataStore', () => {
  it('creates rows with an id and timestamps in the mapped table', async () => {
    // Arrange
    const adapter = fakeAdapter()
    const { store } = setup({}, adapter)

    // Act
    const user = await store.create('user', { name: 'Ada' })

    // Assert
    expect(user).toEqual({ id: 'id1', name: 'Ada', createdAt: NOW, updatedAt: NOW })
    expect(adapter.tables.users).toHaveLength(1)
  })

  it('lets a create.before hook change or cancel the data', async () => {
    // Arrange
    const { store } = setup({
      user: {
        create: {
          before: (data) => (data.name === 'blocked' ? false : { ...data, name: 'Changed' }),
        },
      },
    })

    // Act
    const changed = await store.create('user', { name: 'Ada' })
    const cancelled = await store.create('user', { name: 'blocked' })

    // Assert
    expect(changed?.name).toBe('Changed')
    expect(cancelled).toBeNull()
  })

  it('runs after hooks with the stored row', async () => {
    // Arrange
    const after = vi.fn()
    const { store } = setup({ user: { create: { after }, update: { after }, delete: { after } } })
    const user = await store.create('user', { name: 'Ada' })

    // Act
    await store.update('user', [{ field: 'id', value: user?.id }], { name: 'Grace' })
    await store.delete('user', [{ field: 'id', value: user?.id }])

    // Assert
    expect(after).toHaveBeenCalledTimes(3)
    expect(after.mock.calls[2]?.[0]).toMatchObject({ name: 'Grace' })
  })

  it('stamps updatedAt on update and updateMany', async () => {
    // Arrange
    const { store, adapter } = setup()
    await store.create('user', { name: 'Ada', role: 'a' })

    // Act
    const count = await store.updateMany('user', [{ field: 'role', value: 'a' }], { role: 'b' })

    // Assert
    expect(count).toBe(1)
    expect(adapter.tables.users?.[0]).toMatchObject({ role: 'b', updatedAt: NOW })
  })

  it('lets delete.before see the row and cancel the delete', async () => {
    // Arrange
    const before = vi.fn().mockReturnValue(false)
    const { store } = setup({ user: { delete: { before } } })
    await store.create('user', { name: 'Ada' })

    // Act
    const deleted = await store.delete('user', [{ field: 'name', value: 'Ada' }])

    // Assert
    expect(deleted).toBe(false)
    expect(before.mock.calls[0]?.[0]).toMatchObject({ name: 'Ada' })
    expect(await store.count('user')).toBe(1)
  })

  it('reports false when deleting a missing row and null when updating one', async () => {
    // Arrange
    const { store } = setup()

    // Act
    const deleted = await store.delete('user', [{ field: 'id', value: 'nope' }])
    const updated = await store.update('user', [{ field: 'id', value: 'nope' }], { name: 'x' })

    // Assert
    expect(deleted).toBe(false)
    expect(updated).toBeNull()
  })

  it('omits createdAt and updatedAt for models that do not declare them', async () => {
    // Arrange
    const adapter = fakeAdapter()
    const schema = {
      ...coreSchema,
      counter: {
        modelName: 'counter',
        fields: {
          key: { type: 'string' as const, required: true },
          count: { type: 'number' as const, required: true },
        },
      },
      audit: {
        modelName: 'audit',
        fields: {
          action: { type: 'string' as const, required: true },
          createdAt: { type: 'date' as const, required: true },
        },
      },
    }
    const store = createDataStore({
      adapter,
      schema,
      generateId: () => 'c1',
      now: () => NOW,
    })

    // Act
    const createdCounter = await store.create('counter', { key: 'k', count: 1 })
    const updatedCounter = await store.update('counter', [{ field: 'id', value: 'c1' }], {
      count: 2,
    })
    const updatedMany = await store.updateMany('counter', [{ field: 'key', value: 'k' }], {
      count: 3,
    })
    const createdAudit = await store.create('audit', { action: 'login' })

    // Assert
    expect(createdCounter).toEqual({ id: 'c1', key: 'k', count: 1 })
    expect(updatedCounter).toEqual({ id: 'c1', key: 'k', count: 2 })
    expect(updatedMany).toBe(1)
    expect(adapter.tables.counter?.[0]).toEqual({ id: 'c1', key: 'k', count: 3 })
    expect(createdAudit).toEqual({ id: 'c1', action: 'login', createdAt: NOW })
    expect(adapter.tables.audit?.[0]).not.toHaveProperty('updatedAt')
  })

  it('delegates delete without hooks directly to adapter.deleteMany atomically', async () => {
    // Arrange
    const adapter = fakeAdapter()
    const findOne = vi.spyOn(adapter, 'findOne')
    const deleteMany = vi.spyOn(adapter, 'deleteMany')
    const { store } = setup({}, adapter)
    const user = await store.create('user', { name: 'Ada' })

    // Act
    const deleted = await store.delete('user', [{ field: 'id', value: user?.id }])
    const missing = await store.delete('user', [{ field: 'id', value: user?.id }])

    // Assert
    expect(deleted).toBe(true)
    expect(missing).toBe(false)
    expect(findOne).not.toHaveBeenCalled()
    expect(deleteMany).toHaveBeenCalledTimes(2)
  })

  it('finds, lists, counts and deletes many', async () => {
    // Arrange
    const { store } = setup()
    await store.create('session', { userId: 'u1' })
    await store.create('session', { userId: 'u1' })

    // Act
    const one = await store.findOne('session', [{ field: 'userId', value: 'u1' }])
    const many = await store.findMany('session', { where: [{ field: 'userId', value: 'u1' }] })
    const removed = await store.deleteMany('session', [{ field: 'userId', value: 'u1' }])

    // Assert
    expect(one).not.toBeNull()
    expect(many).toHaveLength(2)
    expect(removed).toBe(2)
  })

  it('rejects an unknown model', async () => {
    // Arrange
    const { store } = setup()

    // Act
    const result = store.findOne('nothing', [])

    // Assert
    await expect(result).rejects.toThrow(/Unknown model "nothing"/)
  })

  it('uses the adapter transaction when there is one, and runs in order when not', async () => {
    // Arrange
    const plain = setup()
    const transactional = fakeAdapter()
    const transaction = vi.fn((run: (tx: Adapter) => Promise<unknown>) => run(transactional))
    const withTx = setup({}, { ...transactional, transaction } as FakeAdapter)

    // Act
    const a = await plain.store.transaction(async (tx) => tx.create('user', { name: 'A' }))
    const b = await withTx.store.transaction(async (tx) => tx.create('user', { name: 'B' }))

    // Assert
    expect(a?.name).toBe('A')
    expect(b?.name).toBe('B')
    expect(transaction).toHaveBeenCalledOnce()
  })
})
