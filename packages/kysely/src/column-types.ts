import { type ColumnDefinition, isKeyColumn, type TableDefinition } from '@authward/core'
import type { KyselyDatabaseType } from './database-type'

type TypeMap = Readonly<Record<ColumnDefinition['type'], string>>

/** Column types for plain columns. Strings that need an index get a key type instead. */
const TYPES: Readonly<Record<KyselyDatabaseType, TypeMap>> = {
  postgres: {
    string: 'text',
    number: 'double precision',
    boolean: 'boolean',
    date: 'timestamptz',
    json: 'jsonb',
  },
  mysql: {
    string: 'text',
    number: 'double',
    boolean: 'boolean',
    date: 'datetime(3)',
    json: 'json',
  },
  sqlite: { string: 'text', number: 'real', boolean: 'integer', date: 'text', json: 'text' },
  mssql: {
    string: 'nvarchar(max)',
    number: 'float',
    boolean: 'bit',
    date: 'datetime2',
    json: 'nvarchar(max)',
  },
}

/** Text that can be indexed: MySQL and SQL Server cannot index unbounded text. */
const KEY_TEXT: Readonly<Record<KyselyDatabaseType, (length: number) => string>> = {
  postgres: () => 'text',
  mysql: (length) => `varchar(${length})`,
  sqlite: () => 'text',
  mssql: (length) => `nvarchar(${length})`,
}

// The default collations of MySQL and SQL Server ignore letter case, and MySQL's ignores
// accents too, so `victim@exámple.com` would match `victim@example.com`. Compare exactly.
const COLLATE: Readonly<Record<KyselyDatabaseType, string>> = {
  postgres: '',
  mysql: ' collate utf8mb4_bin',
  sqlite: '',
  mssql: ' collate Latin1_General_100_BIN2',
}

const SERIAL_KEY: Readonly<Record<KyselyDatabaseType, string>> = {
  postgres: 'integer',
  mysql: 'integer',
  sqlite: 'integer',
  mssql: 'int',
}

/** The SQL type of a column for one database and id strategy. */
export function columnType(
  table: TableDefinition,
  column: ColumnDefinition,
  type: KyselyDatabaseType,
  ids: 'string' | 'serial',
): string {
  if (column.isId && ids === 'serial') return SERIAL_KEY[type]
  if (column.type !== 'string') return TYPES[type][column.type]
  const text = isKeyColumn(table, column)
    ? KEY_TEXT[type](column.maxLength ?? 255)
    : TYPES[type].string
  return `${text}${COLLATE[type]}`
}

/** A column's fixed default as SQL, or `undefined` when it has none. */
export function defaultSql(
  table: TableDefinition,
  column: ColumnDefinition,
  type: KyselyDatabaseType,
): string | undefined {
  const value = column.defaultValue
  if (value === undefined || column.isId) return undefined
  if (typeof value === 'number') return String(value)
  if (typeof value === 'boolean') {
    if (type === 'postgres' || type === 'mysql') return String(value)
    return value ? '1' : '0'
  }
  const quoted = `'${value.replaceAll("'", "''")}'`
  if (type === 'mssql') return `N${quoted}`
  if (type !== 'mysql') return quoted
  // MySQL reads a backslash as an escape, and takes a default on `text` only in brackets.
  const escaped = quoted.replaceAll('\\', '\\\\')
  return isKeyColumn(table, column) ? escaped : `(${escaped})`
}
