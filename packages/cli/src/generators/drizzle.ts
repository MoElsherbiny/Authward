import { type ColumnDefinition, isKeyColumn, type TableDefinition, tableKeys } from '@authward/core'

/** The SQL databases Drizzle supports. Cloudflare D1 and libSQL use `sqlite`. */
export type DrizzleProvider = 'pg' | 'mysql' | 'sqlite'

/** Settings for {@link generateDrizzleSchema}. */
export interface DrizzleSchemaOptions {
  /** The Drizzle dialect the schema is for: `pg`, `mysql` or `sqlite`. */
  readonly provider: DrizzleProvider
  /** `serial` when the database makes ids. Default `string`. */
  readonly ids?: 'string' | 'serial'
  /** The PostgreSQL schema that holds the tables, written as `pgSchema`. */
  readonly schema?: string
}

const CORE = { pg: 'pg-core', mysql: 'mysql-core', sqlite: 'sqlite-core' } as const
const TABLE = { pg: 'pgTable', mysql: 'mysqlTable', sqlite: 'sqliteTable' } as const

/** `suite_item` becomes `suiteItem`. */
export function camelCase(name: string): string {
  return name.replace(/[^A-Za-z0-9]+(.)/g, (_match, letter: string) => letter.toUpperCase())
}

// The same column types as the adapter's own tables in `runtime-tables.ts`.
function columnType(
  column: ColumnDefinition,
  options: DrizzleSchemaOptions,
  keyed: boolean,
): string {
  const name = `'${column.name}'`
  const serial = column.isId && options.ids === 'serial'
  if (options.provider === 'pg') {
    if (serial) return `integer(${name})`
    return {
      string: `text(${name})`,
      number: `doublePrecision(${name})`,
      boolean: `boolean(${name})`,
      date: `timestamp(${name}, { withTimezone: true, mode: 'date', precision: 3 })`,
      json: `jsonb(${name})`,
    }[column.type]
  }
  if (options.provider === 'mysql') {
    if (serial) return `int(${name})`
    return {
      string: keyed ? `varchar(${name}, { length: ${column.maxLength ?? 255} })` : `text(${name})`,
      number: `double(${name})`,
      boolean: `boolean(${name})`,
      date: `datetime(${name}, { mode: 'date', fsp: 3 })`,
      json: `json(${name})`,
    }[column.type]
  }
  if (serial) return `integer(${name}, { mode: 'number' })`
  return {
    string: `text(${name})`,
    number: `real(${name})`,
    boolean: `integer(${name}, { mode: 'boolean' })`,
    date: `text(${name})`,
    json: `text(${name}, { mode: 'json' })`,
  }[column.type]
}

function primaryKey(options: DrizzleSchemaOptions): string {
  if (options.ids !== 'serial') return '.primaryKey()'
  if (options.provider === 'pg') return '.generatedByDefaultAsIdentity().primaryKey()'
  if (options.provider === 'mysql') return '.autoincrement().primaryKey()'
  return '.primaryKey({ autoIncrement: true })'
}

/** Text as a single-quoted TypeScript string. */
const quoted = (text: string): string =>
  `'${JSON.stringify(text).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`

function defaultCall(
  column: ColumnDefinition,
  options: DrizzleSchemaOptions,
  keyed: boolean,
): string {
  const value = column.defaultValue
  if (value === undefined || column.isId) return ''
  if (typeof value !== 'string') {
    const rendered = typeof value === 'object' && value !== null ? JSON.stringify(value) : value
    return `.default(${rendered})`
  }
  if (options.provider !== 'mysql' || keyed) return `.default(${quoted(value)})`
  // MySQL takes a default on \`text\` only as an expression in brackets.
  const literal = value.replaceAll('\\', '\\\\').replaceAll("'", "''")
  return `.default(sql.raw(${quoted(`('${literal}')`)}))`
}

function columnLine(
  owner: TableDefinition,
  column: ColumnDefinition,
  byName: Map<string, TableDefinition>,
  options: DrizzleSchemaOptions,
): string {
  const keyed = isKeyColumn(owner, column)
  let code = columnType(column, options, keyed) + defaultCall(column, options, keyed)
  if (column.primaryKey) code += primaryKey(options)
  else if (column.required) code += '.notNull()'
  if (column.unique && !column.primaryKey) code += '.unique()'
  const target = column.references
  if (target) {
    const table = byName.get(target.table)
    const property =
      table?.columns.find((other) => other.name === target.column)?.field ?? target.column
    code += `.references(() => ${camelCase(table?.model ?? target.table)}.${property}, { onDelete: '${target.onDelete}' })`
  }
  return `    ${column.field}: ${code},`
}

function usedHelpers(code: string): string[] {
  const names = new Set<string>()
  for (const match of code.matchAll(/\b([a-zA-Z]+)\(/g)) if (match[1]) names.add(match[1])
  return [...names]
}

const HELPERS = new Set([
  'text',
  'integer',
  'int',
  'doublePrecision',
  'double',
  'real',
  'boolean',
  'timestamp',
  'datetime',
  'jsonb',
  'json',
  'varchar',
  'index',
  'uniqueIndex',
  'pgSchema',
  'pgTable',
  'mysqlTable',
  'sqliteTable',
])

/** Indexes, and uniques that span several columns; the others sit on their column. */
function keyLines(table: TableDefinition): string[] {
  const field = (name: string): string =>
    `table.${table.columns.find((column) => column.name === name)?.field ?? name}`
  return tableKeys(table)
    .filter((key) => !key.unique || key.columns.length > 1)
    .map((key) => {
      const columns = key.columns.map(field).join(', ')
      return `    ${key.unique ? 'uniqueIndex' : 'index'}('${key.name}').on(${columns}),`
    })
}

/**
 * Writes a Drizzle schema file for Authward's tables, with the column types the
 * Drizzle adapter expects. Pass the exported tables to `drizzleAdapter` as `schema`.
 */
export function generateDrizzleSchema(
  tables: readonly TableDefinition[],
  options: DrizzleSchemaOptions,
): string {
  const byName = new Map(tables.map((table) => [table.name, table]))
  const { provider, schema } = options
  const make = provider === 'pg' && schema ? 'authSchema.table' : TABLE[provider]
  const blocks = tables.map((table) => {
    const columns = table.columns
      .map((column) => columnLine(table, column, byName, options))
      .join('\n')
    const keys = keyLines(table)
    const extra = keys.length > 0 ? `,\n  (table) => [\n${keys.join('\n')}\n  ],` : ''
    return `export const ${camelCase(table.model)} = ${make}(\n  '${table.name}',\n  {\n${columns}\n  }${extra}\n)`
  })
  const container = make === TABLE[provider] ? [] : [`const authSchema = pgSchema('${schema}')`]
  const body = [...container, ...blocks].join('\n\n')
  const used = [...usedHelpers(body)].filter((name) => HELPERS.has(name))
  const imports = [
    ...(body.includes('sql.raw(') ? ["import { sql } from 'drizzle-orm'"] : []),
    `import { ${used.sort().join(', ')} } from 'drizzle-orm/${CORE[provider]}'`,
  ]
  return `// Written by \`npx @authward/cli generate\`. Run it again after you change your auth setup.\n${imports.join('\n')}\n\n${body}\n`
}
