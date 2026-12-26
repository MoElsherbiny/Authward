import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type ColumnDefinition, coreSchema, type TableDefinition, toTables } from '@authward/core'
import { getTableColumns, getTableName, type Table } from 'drizzle-orm'
import { createJiti } from 'jiti'
import { describe, expect, it } from 'vitest'
import { type DrizzleProvider, generateDrizzleSchema } from '../src/generators/drizzle'

const tables = toTables(coreSchema)

// The file is written next to the fixtures so it can import drizzle-orm.
async function load(
  provider: DrizzleProvider,
  ids: 'string' | 'serial',
): Promise<Record<string, Table>> {
  const dir = join(import.meta.dirname, 'fixtures', 'generated')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, `${provider}-${ids}.ts`)
  writeFileSync(path, generateDrizzleSchema(tables, { provider, ids }))
  return (await createJiti(import.meta.url).import(path)) as Record<string, Table>
}

describe('generateDrizzleSchema', () => {
  it.each([
    ['pg', 'string'],
    ['pg', 'serial'],
    ['mysql', 'string'],
    ['mysql', 'serial'],
    ['sqlite', 'string'],
    ['sqlite', 'serial'],
  ] as const)('writes a %s schema with %s ids that Drizzle loads', async (provider, ids) => {
    // Act
    const schema = await load(provider, ids)

    // Assert
    expect(
      Object.values(schema)
        .map((table) => getTableName(table))
        .sort(),
    ).toEqual(tables.map((table) => table.name).sort())
    const session = getTableColumns(schema.session as Table)
    expect(session.userId?.name).toBe('userId')
    expect(session.tokenHash?.isUnique).toBe(true)
    expect(session.id?.primary).toBe(true)
  })

  it('serializes object and array json column defaults as valid JSON literals', () => {
    const customTables: TableDefinition[] = [
      {
        model: 'custom',
        name: 'custom',
        columns: [
          {
            field: 'id',
            name: 'id',
            type: 'string',
            required: true,
            unique: false,
            index: false,
            primaryKey: true,
            isId: true,
          },
          {
            field: 'meta',
            name: 'meta',
            type: 'json',
            required: true,
            unique: false,
            index: false,
            primaryKey: false,
            isId: false,
            defaultValue: { role: 'user', flags: ['a'] } as unknown as NonNullable<
              ColumnDefinition['defaultValue']
            >,
          },
        ],
        indexes: [],
      },
    ]

    const code = generateDrizzleSchema(customTables, { provider: 'pg' })

    expect(code).not.toContain('[object Object]')
    expect(code).toContain('.default({"role":"user","flags":["a"]})')
  })
})
