import { describe, expect, it } from 'vitest'
import type { FieldDefinition, SchemaDescription } from './schema'
import { isKeyColumn, tableKeys, withSingleCascades } from './table-keys'
import { toTables } from './tables'

const text: FieldDefinition = { type: 'string' }
const ref = (model: string, onDelete: 'cascade' | 'restrict' = 'cascade') =>
  ({ type: 'string', references: { model, field: 'id', onDelete } }) as const

describe('tableKeys', () => {
  it('lists every key once and drops an index another key covers', () => {
    // Arrange
    const [table] = toTables({
      seat: {
        modelName: 'seat',
        uniques: [
          ['org', 'person'],
          ['org', 'person'],
        ],
        indexes: [['person', 'at'], ['at'], ['code', 'at']],
        fields: {
          org: { ...text, index: true },
          person: { ...text, index: true },
          code: { ...text, unique: true, index: true },
          at: { type: 'date', index: true },
          note: text,
        },
      },
    })
    if (!table) throw new Error('no table')

    // Act
    const keys = tableKeys(table)

    // Assert
    expect(keys).toEqual([
      { name: 'seat_code_key', columns: ['code'], unique: true },
      { name: 'seat_org_person_key', columns: ['org', 'person'], unique: true },
      { name: 'seat_person_at_idx', columns: ['person', 'at'], unique: false },
      { name: 'seat_at_idx', columns: ['at'], unique: false },
      { name: 'seat_code_at_idx', columns: ['code', 'at'], unique: false },
    ])
    expect(table.columns.filter((column) => !isKeyColumn(table, column))).toMatchObject([
      { name: 'note' },
    ])
  })
})

describe('withSingleCascades', () => {
  it('keeps one cascade path between any two tables', () => {
    // Arrange
    const schema: SchemaDescription = {
      org: { modelName: 'org', fields: { parent: ref('org') } },
      person: { modelName: 'person', fields: {} },
      team: { modelName: 'team', fields: { org: ref('org') } },
      seat: {
        modelName: 'seat',
        fields: { team: ref('team'), org: ref('org'), person: ref('person') },
      },
      badge: { modelName: 'badge', fields: { seat: ref('seat'), org: ref('org') } },
    }

    // Act
    const tables = withSingleCascades(toTables(schema))

    // Assert
    const actions = tables.flatMap((table) =>
      table.columns
        .filter((column) => column.references)
        .map((column) => `${table.name}.${column.name} ${column.references?.onDelete}`),
    )
    expect(actions).toEqual([
      'org.parent restrict',
      'team.org cascade',
      'seat.team cascade',
      'seat.org restrict',
      'seat.person cascade',
      'badge.seat cascade',
      'badge.org restrict',
    ])
  })
})
