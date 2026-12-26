import type { ModelDefinition } from '../domain/schema'
import type { Row, SortBy, Where } from './adapter'

/** Turns field names into column names and back for one model. */
export interface FieldMap {
  /** Fills defaults for a new row. */
  withDefaults(row: Row): Row
  toColumns(row: Row): Row
  /** The column name of one field. */
  column(field: string): string
  toFields(row: Row): Row
  where(where: readonly Where[]): Where[]
  sortBy(sortBy: SortBy): SortBy
}

function renameKeys(row: Row, names: ReadonlyMap<string, string>): Row {
  const result: Row = {}
  for (const [key, value] of Object.entries(row)) result[names.get(key) ?? key] = value
  return result
}

function defaultsOf(definition: ModelDefinition): [string, unknown][] {
  return Object.entries(definition.fields)
    .filter(([, spec]) => spec.defaultValue !== undefined)
    .map(([field, spec]) => [field, spec.defaultValue])
}

/**
 * Builds the field map for a model. Models without custom column names or defaults
 * get a map that returns rows as they are.
 */
export function createFieldMap(definition: ModelDefinition): FieldMap {
  const toColumn = new Map<string, string>()
  const toField = new Map<string, string>()
  for (const [field, spec] of Object.entries(definition.fields)) {
    if (!spec.fieldName || spec.fieldName === field) continue
    toColumn.set(field, spec.fieldName)
    toField.set(spec.fieldName, field)
  }
  const defaults = defaultsOf(definition)
  const renamed = toColumn.size > 0
  return {
    withDefaults(row) {
      if (defaults.length === 0) return row
      const result: Row = { ...row }
      for (const [field, value] of defaults) {
        if (result[field] !== undefined) continue
        result[field] = typeof value === 'function' ? (value as () => unknown)() : value
      }
      return result
    },
    column: (field) => toColumn.get(field) ?? field,
    toColumns: (row) => (renamed ? renameKeys(row, toColumn) : row),
    toFields: (row) => (renamed ? renameKeys(row, toField) : row),
    where: (where) =>
      renamed
        ? where.map((clause) => ({ ...clause, field: toColumn.get(clause.field) ?? clause.field }))
        : [...where],
    sortBy: (sortBy) =>
      renamed ? { ...sortBy, field: toColumn.get(sortBy.field) ?? sortBy.field } : sortBy,
  }
}
