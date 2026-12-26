import type { ColumnDefinition, CompositeKey, TableDefinition } from './tables'
import { keyName } from './tables'

/** A unique constraint or lookup index on one or more columns. */
export interface TableKey extends CompositeKey {
  readonly unique: boolean
}

const startsWith = (columns: readonly string[], start: readonly string[]): boolean =>
  start.every((column, index) => columns[index] === column)

/**
 * Every unique constraint and index of a table, the ones on a single column included, and the
 * primary key left out. A lookup index that another key already covers, because that key
 * starts with the same columns, is dropped. Adapters and generators create exactly these.
 */
export function tableKeys(table: TableDefinition): TableKey[] {
  const single = (column: ColumnDefinition, unique: boolean): TableKey => ({
    name: keyName(table.name, [column.name], unique ? 'key' : 'idx'),
    columns: [column.name],
    unique,
  })
  const uniques = [
    ...table.columns.filter((c) => c.unique && !c.primaryKey).map((c) => single(c, true)),
    ...(table.uniques ?? []).map((key) => ({ ...key, unique: true })),
  ]
  const indexes = [
    ...table.columns.filter((c) => c.index && !c.unique).map((c) => single(c, false)),
    ...(table.indexes ?? []).map((key) => ({ ...key, unique: false })),
  ]
  const kept: TableKey[] = []
  for (const key of uniques) if (!kept.some((other) => other.name === key.name)) kept.push(key)
  for (const [position, key] of indexes.entries()) {
    const covers = (other: CompositeKey): boolean => startsWith(other.columns, key.columns)
    const later = indexes.slice(position + 1)
    // Of two equal indexes the later one stays.
    if (!kept.some((other) => other.unique && covers(other)) && !later.some(covers)) {
      const longer = kept.some((other) => !other.unique && covers(other))
      if (!longer) kept.push(key)
    }
  }
  return kept
}

/**
 * True when a column is an id, unique, or part of an index. MySQL and SQL Server can't index
 * unbounded text, so such columns need a length there.
 */
export function isKeyColumn(table: TableDefinition, column: ColumnDefinition): boolean {
  if (column.isId || column.unique || column.index) return true
  const inKey = (key: CompositeKey): boolean => key.columns.includes(column.name)
  return (table.uniques ?? []).some(inKey) || (table.indexes ?? []).some(inKey)
}

/** The foreign keys that delete or clear rows, as `parent -> children`. */
type Paths = Map<string, Set<string>>

function reachable(from: string, paths: Paths): Set<string> {
  const seen = new Set([from])
  for (const table of seen) for (const next of paths.get(table) ?? []) seen.add(next)
  return seen
}

/** Whether one more path from `parent` to `child` would reach some table twice. */
function reachesTwice(parent: string, child: string, paths: Paths): boolean {
  const below = reachable(child, paths)
  if (below.has(parent)) return true
  for (const table of [...paths.keys(), parent]) {
    const reached = reachable(table, paths)
    if (!reached.has(parent)) continue
    for (const target of below) if (reached.has(target)) return true
  }
  return false
}

/**
 * The same tables with redundant cascades turned off, for SQL Server, which refuses a foreign
 * key when deleting one row could reach a table along two paths (error 1785). The first path
 * stays; Authward deletes child rows itself, so nothing is left behind.
 */
export function withSingleCascades(tables: readonly TableDefinition[]): TableDefinition[] {
  const paths: Paths = new Map()
  return tables.map((table) => ({
    ...table,
    columns: table.columns.map((column) => {
      const target = column.references
      if (!target || target.onDelete === 'restrict') return column
      if (reachesTwice(target.table, table.name, paths))
        return { ...column, references: { ...target, onDelete: 'restrict' as const } }
      paths.set(target.table, new Set([...(paths.get(target.table) ?? []), table.name]))
      return column
    }),
  }))
}
