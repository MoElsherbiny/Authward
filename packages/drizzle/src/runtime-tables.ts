import { type ColumnDefinition, isKeyColumn, type TableDefinition } from '@authward/core'
import type { Table } from 'drizzle-orm'
import * as mysql from 'drizzle-orm/mysql-core'
import * as pg from 'drizzle-orm/pg-core'
import * as sqlite from 'drizzle-orm/sqlite-core'

/** The SQL databases the Drizzle adapter supports. D1 uses `sqlite`. */
export type DrizzleProvider = 'pg' | 'mysql' | 'sqlite'

type Ids = 'string' | 'serial'
type Builder = {
  notNull(): Builder
  primaryKey(): Builder
  unique(): Builder
  default(value: unknown): Builder
}

function pgColumn(spec: ColumnDefinition, ids: Ids): unknown {
  if (spec.isId && ids === 'serial')
    return spec.primaryKey
      ? pg.integer(spec.name).generatedByDefaultAsIdentity()
      : pg.integer(spec.name)
  switch (spec.type) {
    case 'number':
      return pg.doublePrecision(spec.name)
    case 'boolean':
      return pg.boolean(spec.name)
    case 'date':
      return pg.timestamp(spec.name, { withTimezone: true, mode: 'date', precision: 3 })
    case 'json':
      return pg.jsonb(spec.name)
    default:
      return pg.text(spec.name)
  }
}

function mysqlColumn(spec: ColumnDefinition, ids: Ids, keyed: boolean): unknown {
  if (spec.isId && ids === 'serial')
    return spec.primaryKey ? mysql.int(spec.name).autoincrement() : mysql.int(spec.name)
  switch (spec.type) {
    case 'number':
      return mysql.double(spec.name)
    case 'boolean':
      return mysql.boolean(spec.name)
    case 'date':
      return mysql.datetime(spec.name, { mode: 'date', fsp: 3 })
    case 'json':
      return mysql.json(spec.name)
    default:
      return keyed
        ? mysql.varchar(spec.name, { length: spec.maxLength ?? 255 })
        : mysql.text(spec.name)
  }
}

function sqliteColumn(spec: ColumnDefinition, ids: Ids): unknown {
  if (spec.isId && ids === 'serial')
    return spec.primaryKey
      ? sqlite.integer(spec.name, { mode: 'number' }).primaryKey({ autoIncrement: true })
      : sqlite.integer(spec.name, { mode: 'number' })
  switch (spec.type) {
    case 'number':
      return sqlite.real(spec.name)
    case 'boolean':
      return sqlite.integer(spec.name, { mode: 'boolean' })
    case 'json':
      return sqlite.text(spec.name, { mode: 'json' })
    // Dates are ISO text, the same layout the Kysely adapter and the CLI create.
    default:
      return sqlite.text(spec.name)
  }
}

const COLUMN = { pg: pgColumn, mysql: mysqlColumn, sqlite: sqliteColumn }

function finish(builder: Builder, spec: ColumnDefinition, provider: DrizzleProvider, ids: Ids) {
  let result = builder
  const serialKey = spec.primaryKey && ids === 'serial'
  if (spec.primaryKey && !(serialKey && provider === 'sqlite')) result = result.primaryKey()
  if (spec.required && !serialKey) result = result.notNull()
  if (spec.unique && !spec.primaryKey) result = result.unique()
  if (spec.defaultValue !== undefined && !spec.isId) result = result.default(spec.defaultValue)
  return result
}

/**
 * Builds Drizzle tables from Authward's table definitions, for apps that do not
 * pass their own Drizzle schema. Property names are the database column names.
 */
export function runtimeTables(
  tables: readonly TableDefinition[],
  provider: DrizzleProvider,
  ids: Ids,
  databaseSchema?: string,
): Map<string, Table> {
  const pgTable = databaseSchema ? pg.pgSchema(databaseSchema).table : pg.pgTable
  const make = { pg: pgTable, mysql: mysql.mysqlTable, sqlite: sqlite.sqliteTable }[provider]
  const result = new Map<string, Table>()
  for (const table of tables) {
    const columns: Record<string, Builder> = {}
    for (const spec of table.columns)
      columns[spec.name] = finish(
        COLUMN[provider](spec, ids, isKeyColumn(table, spec)) as Builder,
        spec,
        provider,
        ids,
      )
    result.set(table.name, (make as (name: string, columns: object) => Table)(table.name, columns))
  }
  return result
}
