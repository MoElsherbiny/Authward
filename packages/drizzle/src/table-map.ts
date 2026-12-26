import { AuthwardError, type Row, type TableDefinition } from '@authward/core'
import {
  type Column,
  getTableColumns,
  getTableName,
  is,
  type Table,
  Table as TableClass,
} from 'drizzle-orm'

/** One Drizzle table and the way between its property names and column names. */
export interface MappedTable {
  readonly table: Table
  /** The Drizzle column for a database column name. */
  column(name: string): Column
  /** A row keyed by database column names, rekeyed by Drizzle property names. */
  toProperties(row: Row): Row
  /** A row from Drizzle, rekeyed by database column names. */
  toColumns(row: Row): Row
}

function mapTable(table: Table): MappedTable {
  const byName = new Map<string, { key: string; column: Column }>()
  const nameOf = new Map<string, string>()
  for (const [key, column] of Object.entries(getTableColumns(table) as Record<string, Column>)) {
    byName.set(column.name, { key, column })
    nameOf.set(key, column.name)
  }
  const tableName = getTableName(table)
  return {
    table,
    column(name) {
      const found = byName.get(name)
      if (!found)
        throw new AuthwardError('INTERNAL_ERROR', {
          message: `The Drizzle table "${tableName}" has no column "${name}". Run "npx @authward/cli generate".`,
        })
      return found.column
    },
    toProperties(row) {
      const result: Row = {}
      for (const [name, value] of Object.entries(row)) result[byName.get(name)?.key ?? name] = value
      return result
    },
    toColumns(row) {
      const result: Row = {}
      for (const [key, value] of Object.entries(row)) result[nameOf.get(key) ?? key] = value
      return result
    },
  }
}

function tablesByName(schema: Readonly<Record<string, unknown>>): Map<string, Table> {
  const byName = new Map<string, Table>()
  for (const value of Object.values(schema))
    if (is(value, TableClass)) byName.set(getTableName(value), value)
  return byName
}

/** What a Drizzle schema lacks: whole tables, or columns of a table. Empty when it is complete. */
export function schemaProblems(
  definitions: readonly TableDefinition[],
  schema: Readonly<Record<string, unknown>>,
): string[] {
  const byName = tablesByName(schema)
  return definitions.flatMap((definition) => {
    const table = byName.get(definition.name)
    if (!table) return [`no Drizzle table is named "${definition.name}"`]
    const names = Object.values(getTableColumns(table) as Record<string, Column>).map(
      (column) => column.name,
    )
    return definition.columns
      .filter((column) => !names.includes(column.name))
      .map((column) => `the Drizzle table "${definition.name}" has no column "${column.name}"`)
  })
}

/** Finds the Drizzle table for each Authward table, by database table name. */
export function mapTables(
  definitions: readonly TableDefinition[],
  schema: Readonly<Record<string, unknown>>,
): Map<string, MappedTable> {
  const byName = tablesByName(schema)
  const result = new Map<string, MappedTable>()
  for (const definition of definitions) {
    const table = byName.get(definition.name)
    if (table) result.set(definition.name, mapTable(table))
  }
  return result
}
