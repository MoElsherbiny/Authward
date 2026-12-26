import { type FieldType, type TableDefinition, type TableKey, tableKeys } from '@authward/core'
import type { Db } from 'mongodb'
import { mongoField } from './filter'

const BSON_TYPE: Readonly<Record<FieldType, string>> = {
  string: 'string',
  number: 'number',
  boolean: 'bool',
  date: 'date',
  json: 'object',
}

function indexOptions(table: TableDefinition, key: TableKey): Record<string, unknown> {
  if (!key.unique) return { name: key.name }
  // A unique index counts every missing value as the same value, so a key with optional
  // fields covers only the documents where they all hold a value.
  const optional = table.columns.filter(
    (column) => key.columns.includes(column.name) && !column.required,
  )
  if (optional.length === 0) return { name: key.name, unique: true }
  return {
    name: key.name,
    unique: true,
    partialFilterExpression: Object.fromEntries(
      optional.map((column) => [column.name, { $type: BSON_TYPE[column.type] }]),
    ),
  }
}

/**
 * Creates the unique and lookup indexes for every table. Existing indexes with the
 * same name and keys are left as they are, so this is safe to run on every start.
 */
export async function ensureIndexes(db: Db, tables: readonly TableDefinition[]): Promise<void> {
  for (const table of tables)
    for (const key of tableKeys(table)) {
      const fields: [string, 1][] = key.columns.map((column) => [mongoField(column), 1])
      await db.collection(table.name).createIndex(fields, indexOptions(table, key))
    }
}
