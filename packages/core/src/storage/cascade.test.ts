import { describe, expect, it } from 'vitest'
import { fakeAdapter } from '../../test/fixtures/fake-adapter'
import type { FieldDefinition, SchemaDescription } from '../domain/schema'
import type { Row } from './adapter'
import { cascadeDelete } from './cascade'
import { createDataStore } from './data-store'

const ref = (model: string, onDelete?: 'cascade' | 'set null' | 'restrict'): FieldDefinition => ({
  type: 'string',
  required: false,
  references: { model, field: 'id', ...(onDelete ? { onDelete } : {}) },
})
const schema: SchemaDescription = {
  org: { modelName: 'org', fields: {} },
  team: { modelName: 'team', fields: { org: ref('org') } },
  token: { modelName: 'token', fields: { team: ref('team', 'cascade') } },
  note: { modelName: 'note', fields: { org: ref('org', 'set null') } },
  invoice: { modelName: 'invoice', fields: { org: ref('org', 'restrict') } },
}

function setup(tables: Record<string, Row[]>) {
  const adapter = fakeAdapter(tables)
  const store = createDataStore({
    adapter,
    schema,
    generateId: undefined,
    now: () => new Date(),
  })
  const ids = (table: string) => (adapter.tables[table] ?? []).map((row) => row.id)
  return { adapter, store, ids }
}

describe('cascadeDelete', () => {
  it('deletes, clears or keeps child rows as each reference says', async () => {
    // Arrange
    const { adapter, store, ids } = setup({
      team: [
        { id: 't1', org: 'o1' },
        { id: 't2', org: 'o2' },
      ],
      token: [
        { id: 'k1', team: 't1' },
        { id: 'k2', team: 't2' },
      ],
      note: [{ id: 'n1', org: 'o1' }],
      invoice: [{ id: 'i1', org: 'o1' }],
    })

    // Act
    await cascadeDelete(store, schema, 'org', ['o1'])

    // Assert
    expect(ids('team')).toEqual(['t2'])
    expect(ids('token')).toEqual(['k2'])
    expect(adapter.tables.note).toEqual([{ id: 'n1', org: null }])
    expect(adapter.tables.invoice).toEqual([{ id: 'i1', org: 'o1' }])
  })

  it('reaches every grandchild when there are more children than one batch', async () => {
    // Arrange
    const many = Array.from({ length: 501 }, (_, index) => index)
    const { store, ids } = setup({
      team: many.map((n) => ({ id: `t${n}`, org: 'o1' })),
      token: many.map((n) => ({ id: `k${n}`, team: `t${n}` })),
    })

    // Act
    await cascadeDelete(store, schema, 'org', ['o1'])

    // Assert
    expect(ids('team')).toEqual([])
    expect(ids('token')).toEqual([])
  })

  it('touches nothing when no row was deleted', async () => {
    // Arrange
    const { store, ids } = setup({ team: [{ id: 't1', org: 'o1' }] })

    // Act
    await cascadeDelete(store, schema, 'org', [])

    // Assert
    expect(ids('team')).toEqual(['t1'])
  })
})
