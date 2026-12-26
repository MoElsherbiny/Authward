import { describe, expect, it } from 'vitest'
import { customiseSchema } from './customise-schema'
import { coreSchema, type SchemaDescription } from './schema'
import { toTables } from './tables'

describe('toTables', () => {
  it('lists every core table with id first', () => {
    const tables = toTables(coreSchema)

    expect(tables.map((table) => table.name)).toEqual([
      'user',
      'session',
      'account',
      'verification',
    ])
    expect(tables[0]?.columns[0]).toMatchObject({ name: 'id', primaryKey: true, isId: true })
  })

  it('marks references and their target table', () => {
    const session = toTables(coreSchema).find((table) => table.model === 'session')
    const userId = session?.columns.find((column) => column.field === 'userId')

    expect(userId).toMatchObject({
      isId: true,
      index: true,
      references: { table: 'user', column: 'id', onDelete: 'cascade' },
    })
  })

  it('uses custom table and column names', () => {
    const schema = customiseSchema(coreSchema, {
      plugins: [],
      models: { user: { modelName: 'users', fields: { emailVerified: 'email_verified' } } },
    })

    const tables = toTables(schema)
    const user = tables.find((table) => table.model === 'user')
    const session = tables.find((table) => table.model === 'session')

    expect(user?.name).toBe('users')
    expect(user?.columns.map((column) => column.name)).toContain('email_verified')
    expect(session?.columns.find((c) => c.field === 'userId')?.references?.table).toBe('users')
  })

  it('puts a table after the tables it points at', () => {
    const schema: SchemaDescription = {
      member: {
        modelName: 'member',
        fields: { teamId: { type: 'string', references: { model: 'team', field: 'id' } } },
      },
      team: { modelName: 'team', fields: { name: { type: 'string' } } },
    }

    expect(toTables(schema).map((table) => table.name)).toEqual(['team', 'member'])
  })

  it('marks optional and unique columns', () => {
    const user = toTables(coreSchema)[0]

    expect(user?.columns.find((c) => c.name === 'image')?.required).toBe(false)
    expect(user?.columns.find((c) => c.name === 'email')?.unique).toBe(true)
  })
})
