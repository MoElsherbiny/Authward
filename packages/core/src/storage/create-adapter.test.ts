import { describe, expect, it } from 'vitest'
import { customiseSchema } from '../domain/customise-schema'
import { AuthwardError } from '../domain/errors'
import { coreSchema } from '../domain/schema'
import { toTables } from '../domain/tables'
import type { Row } from './adapter'
import { type AdapterDriver, createAdapter } from './create-adapter'

const schema = customiseSchema(coreSchema, {
  plugins: [],
  additionalFields: { user: { tags: { type: 'json', required: false } } },
})
const tables = toTables(schema)

/** A driver that stores rows as given, like a database with no type support. */
function rawDriver(store: Row[] = []): AdapterDriver & { store: Row[] } {
  let nextId = 1
  const driver: AdapterDriver & { store: Row[] } = {
    store,
    async create({ data }) {
      const row = { id: nextId++, ...data }
      store.push(row)
      return row
    },
    findOne: async ({ where }) =>
      store.find((row) => where.every((w) => row[w.field] === w.value)) ?? null,
    findMany: async () => store,
    update: async () => null,
    updateMany: async () => 0,
    delete: async () => {},
    deleteMany: async () => 0,
    count: async () => store.length,
  }
  return driver
}

describe('createAdapter', () => {
  it('converts values the driver cannot store, and reads them back', async () => {
    const driver = rawDriver()
    const adapter = createAdapter({ id: 'raw', driver: () => driver })
    adapter.setup?.({ tables, ids: 'string' })
    const at = new Date('2026-01-02T03:04:05.000Z')

    const row = await adapter.create({
      model: 'user',
      data: {
        id: 'u1',
        name: 'A',
        email: 'a@x.io',
        emailVerified: true,
        tags: ['a'],
        createdAt: at,
      },
    })

    expect(driver.store[0]).toMatchObject({
      emailVerified: 1,
      tags: '["a"]',
      createdAt: at.toISOString(),
    })
    expect(row).toMatchObject({ emailVerified: true, tags: ['a'], createdAt: at })
  })

  it('passes native values to drivers that support them', async () => {
    const driver = rawDriver()
    const adapter = createAdapter({
      id: 'native',
      capabilities: { json: true, dates: true, booleans: true },
      driver: () => driver,
    })
    adapter.setup?.({ tables, ids: 'string' })

    await adapter.create({
      model: 'user',
      data: { id: 'u1', emailVerified: false, tags: { a: 1 } },
    })

    expect(driver.store[0]).toMatchObject({ emailVerified: false, tags: { a: 1 } })
  })

  it('returns database ids as strings and sends numeric ids in queries', async () => {
    const driver = rawDriver()
    const adapter = createAdapter({ id: 'serial', driver: () => driver })
    adapter.setup?.({ tables, ids: 'serial' })

    const user = await adapter.create({ model: 'user', data: { name: 'A' } })
    const found = await adapter.findOne({ model: 'user', where: [{ field: 'id', value: '1' }] })

    expect(user?.id).toBe('1')
    expect(found?.id).toBe('1')
  })

  it('turns unique violations into CONFLICT', async () => {
    const adapter = createAdapter({
      id: 'unique',
      driver: () => ({ ...rawDriver(), create: () => Promise.reject(new Error('dup')) }),
      isUniqueViolation: (error) => (error as Error).message === 'dup',
    })
    adapter.setup?.({ tables, ids: 'string' })

    const created = adapter.create({ model: 'user', data: { id: 'x' } })

    await expect(created).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('rethrows other driver errors as they are', async () => {
    const failure = new Error('down')
    const adapter = createAdapter({
      id: 'down',
      driver: () => ({ ...rawDriver(), create: () => Promise.reject(failure) }),
    })
    adapter.setup?.({ tables, ids: 'string' })

    await expect(adapter.create({ model: 'user', data: {} })).rejects.toBe(failure)
  })

  it('refuses unknown tables, columns and non-array "in" values', async () => {
    const adapter = createAdapter({ id: 'checks', driver: () => rawDriver() })
    adapter.setup?.({ tables, ids: 'string' })

    await expect(adapter.count({ model: 'nope' })).rejects.toThrow('Unknown table "nope"')
    await expect(
      adapter.findOne({ model: 'user', where: [{ field: 'x;--', value: 1 }] }),
    ).rejects.toThrow('no column "x;--"')
    const badIn = adapter.findMany({
      model: 'user',
      where: [{ field: 'id', value: 'a', operator: 'in' }],
    })
    await expect(badIn).rejects.toBeInstanceOf(AuthwardError)
    const badSort = adapter.findMany({ model: 'user', sortBy: { field: 'nope', direction: 'asc' } })
    await expect(badSort).rejects.toThrow('no column "nope"')
  })

  it('explains that setup is needed before use', async () => {
    const adapter = createAdapter({ id: 'early', driver: () => rawDriver() })

    await expect(adapter.count({ model: 'user' })).rejects.toThrow('not set up')
    expect(adapter.transaction).toBeUndefined()
  })

  it('exposes transaction only when the driver supports it and reuses active tx on nesting', async () => {
    const inner = rawDriver()
    let txCalls = 0
    const withTx = createAdapter({
      id: 'tx',
      driver: () => ({
        ...rawDriver(),
        transaction: (run) => {
          txCalls++
          return run(inner)
        },
      }),
    })
    withTx.setup?.({ tables, ids: 'string' })
    const without = createAdapter({ id: 'plain', driver: () => rawDriver() })
    without.setup?.({ tables, ids: 'string' })

    expect(typeof withTx.transaction).toBe('function')
    expect(without.transaction).toBeUndefined()

    await withTx.transaction?.(async (tx) => {
      await tx.create({ model: 'user', data: { id: 'in-tx' } })
      expect(typeof tx.transaction).toBe('function')
      await tx.transaction?.((nested) => nested.create({ model: 'user', data: { id: 'nested' } }))
    })

    expect(txCalls).toBe(1)
    expect(inner.store).toHaveLength(2)
  })

  it('passes limit, offset and sort to the driver and maps every call', async () => {
    const calls: string[] = []
    const driver = rawDriver([{ id: 'a', emailVerified: 0 }])
    const adapter = createAdapter({
      id: 'calls',
      driver: () => ({
        ...driver,
        findMany: async (args) => {
          calls.push(`${args.limit}/${args.offset}/${args.sortBy?.field}`)
          return driver.store
        },
        update: async () => ({ id: 'a', emailVerified: 1 }),
        updateMany: async () => 2,
        deleteMany: async () => 3,
      }),
    })
    adapter.setup?.({ tables, ids: 'string' })
    const where = [{ field: 'id', value: 'a' }]

    const rows = await adapter.findMany({
      model: 'user',
      limit: 1,
      offset: 2,
      sortBy: { field: 'name', direction: 'asc' },
    })
    const updated = await adapter.update({ model: 'user', where, update: { emailVerified: true } })

    expect(calls).toEqual(['1/2/name'])
    expect(rows[0]?.emailVerified).toBe(false)
    expect(updated?.emailVerified).toBe(true)
    expect(await adapter.updateMany({ model: 'user', where, update: { name: 'B' } })).toBe(2)
    expect(await adapter.deleteMany({ model: 'user', where })).toBe(3)
    await expect(adapter.delete({ model: 'user', where })).resolves.toBeUndefined()
    expect(await adapter.count({ model: 'user', where })).toBe(1)
  })

  it('exposes close() only when the driver provides it', async () => {
    // Arrange
    let closed = 0
    const withClose = createAdapter({
      id: 'closable',
      driver: () => ({
        ...rawDriver(),
        close: async () => {
          closed++
        },
      }),
    })
    withClose.setup?.({ tables, ids: 'string' })
    const withoutClose = createAdapter({ id: 'plain', driver: () => rawDriver() })
    withoutClose.setup?.({ tables, ids: 'string' })

    // Act
    await withClose.close?.()

    // Assert
    expect(closed).toBe(1)
    expect(withoutClose.close).toBeUndefined()
  })
})
