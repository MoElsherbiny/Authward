import { AuthwardError } from '../domain/errors'
import type { ColumnDefinition, TableDefinition } from '../domain/tables'
import type { Row, SortBy, Where } from './adapter'

/** What a driver stores without help. Anything it cannot store is converted first. */
export interface AdapterCapabilities {
  /** The driver stores objects and arrays itself. Otherwise they are sent as JSON text. */
  readonly json?: boolean
  /** The driver accepts `Date` objects. Otherwise dates are sent as ISO 8601 strings. */
  readonly dates?: boolean
  /** The driver accepts booleans. Otherwise they are sent as `1` and `0`. */
  readonly booleans?: boolean
}

/** Converts values between Authward and one database driver. */
export interface ValueConverter {
  input(table: TableDefinition, row: Row): Row
  where(table: TableDefinition, where: readonly Where[] | undefined): Where[]
  sortBy(table: TableDefinition, sortBy: SortBy): SortBy
  output(table: TableDefinition, row: Row): Row
}

function unknownColumn(table: TableDefinition, name: string): AuthwardError {
  return new AuthwardError('INTERNAL_ERROR', {
    message: `The table "${table.name}" has no column "${name}".`,
  })
}

function column(table: TableDefinition, name: string): ColumnDefinition {
  const found = table.columns.find((candidate) => candidate.name === name)
  if (!found) throw unknownColumn(table, name)
  return found
}

function toDate(value: unknown): unknown {
  if (typeof value !== 'string' && typeof value !== 'number') return value
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date
}

function toBoolean(value: unknown): unknown {
  if (typeof value === 'number' || typeof value === 'bigint') return Number(value) === 1
  if (value === '1' || value === 'true') return true
  if (value === '0' || value === 'false') return false
  return value
}

function fromJsonText(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function readValue(spec: ColumnDefinition, value: unknown, serial: boolean): unknown {
  if (value === null || value === undefined) return null
  if (spec.isId && serial) return String(value)
  if (spec.type === 'date') return toDate(value)
  if (spec.type === 'boolean') return toBoolean(value)
  if (spec.type === 'json') return fromJsonText(value)
  if (spec.type === 'number' && (typeof value === 'bigint' || typeof value === 'string'))
    return Number(value)
  return value
}

const isSerialId = (value: string): boolean =>
  /^\d{1,16}$/.test(value) && Number.isSafeInteger(Number(value))

/**
 * Builds the converter for a driver. Output values are always read back by column
 * type, so drivers that return strings for dates or `0` and `1` for booleans still
 * give Authward real dates and booleans.
 */
export function createValueConverter(
  capabilities: AdapterCapabilities,
  serial: boolean,
): ValueConverter {
  const writeTyped = (spec: ColumnDefinition, value: unknown): unknown => {
    if (spec.type === 'date' && value instanceof Date && !capabilities.dates)
      return value.toISOString()
    if (spec.type === 'boolean' && typeof value === 'boolean' && !capabilities.booleans)
      return value ? 1 : 0
    if (spec.type === 'json' && !capabilities.json) return JSON.stringify(value)
    return value
  }
  const writeValue = (spec: ColumnDefinition, value: unknown): unknown => {
    if (value === null || value === undefined) return value
    if (spec.isId && serial && typeof value === 'string') {
      if (isSerialId(value)) return Number(value)
      throw new AuthwardError('BAD_REQUEST', { message: `"${spec.field}" is not a valid id.` })
    }
    return writeTyped(spec, value)
  }
  /** Database-made ids are whole numbers. Text that is not one can't match any row. */
  const impossibleId = (spec: ColumnDefinition, value: unknown): boolean =>
    spec.isId && serial && typeof value === 'string' && !isSerialId(value)
  const writeClause = (spec: ColumnDefinition, clause: Where): Where => {
    const operator = clause.operator ?? 'eq'
    if (operator === 'eq' && impossibleId(spec, clause.value))
      return { ...clause, operator: 'in', value: [] }
    if (operator === 'in' || operator === 'not_in') {
      if (!Array.isArray(clause.value))
        throw new AuthwardError('INTERNAL_ERROR', {
          message: `The "${operator}" operator needs an array for "${clause.field}".`,
        })
      const ids = clause.value.filter((item) => !impossibleId(spec, item))
      return { ...clause, operator, value: ids.map((item) => writeValue(spec, item)) }
    }
    return { ...clause, operator, value: writeValue(spec, clause.value) }
  }
  return {
    input(table, row) {
      const result: Row = {}
      for (const [name, value] of Object.entries(row)) {
        if (value === undefined) continue
        result[name] = writeValue(column(table, name), value)
      }
      return result
    },
    where: (table, where) =>
      (where ?? []).map((clause) => writeClause(column(table, clause.field), clause)),
    sortBy(table, sortBy) {
      column(table, sortBy.field)
      return sortBy
    },
    output(table, row) {
      const result: Row = {}
      for (const spec of table.columns) {
        if (spec.name in row) result[spec.name] = readValue(spec, row[spec.name], serial)
      }
      return result
    },
  }
}
