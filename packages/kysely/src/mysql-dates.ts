import type { Row, TableDefinition, Where } from '@authward/core'
import { type RawBuilder, sql } from 'kysely'

// `datetime` holds no time zone, and mysql2 converts dates with the server's own zone unless
// the pool says otherwise. Two servers in different zones would then disagree on every expiry,
// so dates are written and read here as UTC text, whatever the pool does.
const toUtc = (value: unknown): unknown =>
  value instanceof Date ? value.toISOString().replace('T', ' ').replace('Z', '') : value

/** A row with its dates as UTC text. */
export const utcRow = (row: Row): Row =>
  Object.fromEntries(Object.entries(row).map(([name, value]) => [name, toUtc(value)]))

/** Conditions with their dates as UTC text. */
export const utcWhere = (where: readonly Where[]): Where[] =>
  where.map((clause) => ({
    ...clause,
    value: Array.isArray(clause.value) ? clause.value.map(toUtc) : toUtc(clause.value),
  }))

/** The columns to select, with dates read as ISO 8601 text in UTC. */
export function utcColumns(table: TableDefinition): RawBuilder<unknown> {
  return sql.join(
    table.columns.map((column) => {
      const name = sql.ref(`${table.name}.${column.name}`)
      return column.type === 'date'
        ? sql`date_format(${name}, '%Y-%m-%dT%H:%i:%s.%fZ') as ${sql.ref(column.name)}`
        : name
    }),
  )
}
