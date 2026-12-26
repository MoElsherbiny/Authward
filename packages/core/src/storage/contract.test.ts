import { describe, expect, it } from 'vitest'
import { fakeAdapter } from '../../test/fixtures/fake-adapter'
import type { SchemaDescription } from '../domain/schema'
import { toTables } from '../domain/tables'
import type { Adapter } from './adapter'
import { cascadeDelete } from './cascade'
import { createValueConverter } from './convert-values'
import { createDataStore } from './data-store'

const ref = (model: string, onDelete: 'cascade' | 'set null' = 'cascade') =>
  ({ type: 'string', required: false, references: { model, field: 'id', onDelete } }) as const

const schema: SchemaDescription = {
  org: { modelName: 'org', fields: { name: { type: 'string' } } },
  team: {
    modelName: 'team',
    fields: { orgId: ref('org'), hits: { type: 'number', defaultValue: 0 } },
  },
  person: { modelName: 'person', fields: { teamId: ref('team'), lastOrg: ref('org', 'set null') } },
}

function storeOver(adapter: Adapter, hooks = {}) {
  let id = 0
  return createDataStore({
    adapter,
    schema,
    hooks,
    generateId: () => `id${++id}`,
    now: () => new Date(0),
  })
}

describe('cascadeDelete', () => {
  it('follows references through several tables and clears optional ones', async () => {
    // Arrange
    const adapter = fakeAdapter()
    const store = storeOver(adapter)
    await store.create('team', { id: 't1', orgId: 'o1' })
    await store.create('team', { id: 't2', orgId: 'o2' })
    await store.create('person', { id: 'p1', teamId: 't1', lastOrg: 'o1' })
    await store.create('person', { id: 'p2', teamId: 't2', lastOrg: 'o1' })

    // Act
    await cascadeDelete(store, schema, 'org', ['o1'])

    // Assert
    expect(adapter.tables.team?.map((row) => row.id)).toEqual(['t2'])
    expect(adapter.tables.person).toEqual([{ id: 'p2', teamId: 't2', lastOrg: null }])
  })
})

describe('increment', () => {
  it('loses no count when many callers add at once without an atomic adapter', async () => {
    // Arrange
    const store = storeOver(fakeAdapter())
    await store.create('team', { id: 't1', orgId: 'o1' })
    const where = [{ field: 'id', value: 't1' }]

    // Act
    const results = await Promise.all(
      Array.from({ length: 40 }, () => store.increment('team', where, 'hits', 1)),
    )

    // Assert
    expect(results.every((changed) => changed === 1)).toBe(true)
    expect(await store.findOne('team', where)).toMatchObject({ hits: 40 })
  })
})

describe('database hooks in a transaction', () => {
  function transactional(fail: boolean) {
    const adapter = fakeAdapter()
    const log: string[] = []
    const withTx: Adapter = {
      ...adapter,
      async transaction(run) {
        const result = await run(adapter)
        if (fail) throw new Error('rolled back')
        log.push('commit')
        return result
      },
    }
    const store = storeOver(withTx, { org: { create: { after: () => void log.push('after') } } })
    return { store, log }
  }

  it('runs after hooks once the work is saved', async () => {
    // Arrange
    const { store, log } = transactional(false)

    // Act
    await store.transaction((tx) => tx.create('org', { name: 'Acme' }))

    // Assert
    expect(log).toEqual(['commit', 'after'])
  })

  it('never runs them for work that was rolled back', async () => {
    // Arrange
    const { store, log } = transactional(true)

    // Act
    const run = store.transaction((tx) => tx.create('org', { name: 'Acme' }))

    // Assert
    await expect(run).rejects.toThrow('rolled back')
    expect(log).toEqual([])
  })
})

describe('tables', () => {
  it('carries composite keys, with short names, and fixed defaults', () => {
    // Arrange
    const long = 'x'.repeat(40)
    const tables = toTables({
      a: {
        modelName: 'a',
        fields: {
          one: { type: 'string' },
          [long]: { type: 'string' },
          n: { type: 'number', defaultValue: 0 },
        },
        uniques: [['one', 'n']],
        indexes: [['one', long, 'n', long]],
      },
    })

    // Assert
    expect(tables[0]?.uniques).toEqual([{ name: 'a_one_n_key', columns: ['one', 'n'] }])
    expect(tables[0]?.indexes?.[0]?.name.length).toBeLessThanOrEqual(63)
    expect(tables[0]?.columns.find((c) => c.name === 'n')?.defaultValue).toBe(0)
  })

  it('refuses a key on a field that does not exist', () => {
    // Act & Assert
    expect(() => toTables({ a: { modelName: 'a', fields: {}, uniques: [['nope']] } })).toThrow(
      expect.objectContaining({ code: 'INVALID_OPTIONS' }),
    )
  })
})

describe('ids made by the database', () => {
  const [org] = toTables({ org: schema.org as SchemaDescription[string] })
  if (!org) throw new Error('no table')
  const convert = createValueConverter({}, true)

  it('matches nothing for text that is not an id, and refuses to store it', () => {
    // Act
    const [clause] = convert.where(org, [{ field: 'id', value: "1' or 1=1" }])

    // Assert
    expect(clause).toMatchObject({ operator: 'in', value: [] })
    expect(() => convert.input(org, { id: 'abc' })).toThrow(
      expect.objectContaining({ code: 'BAD_REQUEST' }),
    )
  })
})
