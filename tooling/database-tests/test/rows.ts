import type { ColumnDefinition, Row, TableDefinition } from '@authward/core'

/** The id of a table's row number `n`. */
export const idOf = (table: string, n: number): string => `${table}-${n}`

function value(table: TableDefinition, column: ColumnDefinition, n: number): unknown {
  if (column.primaryKey) return idOf(table.name, n)
  if (column.references) return idOf(column.references.table, n)
  switch (column.type) {
    case 'number':
      return n
    case 'boolean':
      return n % 2 === 0
    case 'date':
      return new Date(Date.UTC(2030, 0, n))
    case 'json':
      return table.name === 'webhookEndpoint' && column.name === 'events'
        ? ['user.created', `event.${n}`]
        : ['a', "it's", { n }]
    default:
      return `${column.name}-${n}`
  }
}

/** Row number `n`. `sparse` leaves every optional column empty. */
export function rowOf(table: TableDefinition, n: number, sparse = false): Row {
  return Object.fromEntries(
    table.columns.map((column) => [
      column.name,
      sparse && !column.required ? null : value(table, column, n),
    ]),
  )
}
