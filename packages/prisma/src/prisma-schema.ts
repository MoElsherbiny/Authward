import {
  type ColumnDefinition,
  type FieldType,
  isKeyColumn,
  type TableDefinition,
  type TableKey,
  tableKeys,
  withSingleCascades,
} from '@authward/core'

/** The databases Prisma supports. */
export type PrismaProvider = 'postgresql' | 'mysql' | 'sqlite' | 'sqlserver' | 'cockroachdb'

/** Settings for {@link generatePrismaSchema}. */
export interface PrismaSchemaOptions {
  /** The Prisma datasource provider, such as `postgresql`, `mysql` or `sqlite`. */
  readonly provider: PrismaProvider
  /** `serial` when the database makes ids. Default `string`. */
  readonly ids?: 'string' | 'serial'
  /** The database schema for the tables, written as `@@schema`. PostgreSQL and SQL Server only. */
  readonly schema?: string
}

const TYPES: Readonly<Record<FieldType, string>> = {
  string: 'String',
  number: 'Float',
  boolean: 'Boolean',
  date: 'DateTime',
  json: 'Json',
}

const ON_DELETE = { cascade: 'Cascade', 'set null': 'SetNull', restrict: 'Restrict' } as const

/** `suite_item` becomes `SuiteItem`. */
export function modelName(table: string): string {
  return table
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0]?.toUpperCase() + part.slice(1))
    .join('')
}

const isJsonText = (column: ColumnDefinition, options: PrismaSchemaOptions): boolean =>
  // Prisma has no Json type on SQL Server, so the adapter stores it as text there.
  column.type === 'json' && options.provider === 'sqlserver'

function scalarType(column: ColumnDefinition, options: PrismaSchemaOptions): string {
  if (column.isId && options.ids === 'serial') return 'Int'
  return isJsonText(column, options) ? 'String' : TYPES[column.type]
}

// A plain `String` is VARCHAR(191) on MySQL and NVARCHAR(1000) on SQL Server, too short for a
// provider's tokens. Neither can index unbounded text, so only keys get a length.
function nativeType(
  table: TableDefinition,
  column: ColumnDefinition,
  options: PrismaSchemaOptions,
): string {
  if (scalarType(column, options) !== 'String') return ''
  const length = isKeyColumn(table, column) ? (column.maxLength ?? 255) : undefined
  if (options.provider === 'mysql')
    return length === undefined ? ' @db.Text' : ` @db.VarChar(${length})`
  if (options.provider === 'sqlserver') return ` @db.NVarChar(${length ?? 'Max'})`
  return ''
}

function defaultValue(
  table: TableDefinition,
  column: ColumnDefinition,
  options: PrismaSchemaOptions,
): string {
  const value = column.defaultValue
  if (value === undefined || column.isId) return ''
  if (typeof value !== 'string') return ` @default(${value})`
  if (options.provider !== 'mysql' || isKeyColumn(table, column))
    return ` @default(${JSON.stringify(value)})`
  // MySQL takes a default on TEXT only as an expression in brackets.
  const literal = `('${value.replaceAll('\\', '\\\\').replaceAll("'", "''")}')`
  return ` @default(dbgenerated(${JSON.stringify(literal)}))`
}

const optionalColumns = (table: TableDefinition, key: TableKey): string[] =>
  key.columns.filter((name) => !table.columns.find((column) => column.name === name)?.required)

/** SQL Server allows one NULL per unique constraint, so optional columns need a partial index. */
const isPartial = (table: TableDefinition, key: TableKey, options: PrismaSchemaOptions): boolean =>
  options.provider === 'sqlserver' && key.unique && optionalColumns(table, key).length > 0

function attributes(
  table: TableDefinition,
  column: ColumnDefinition,
  options: PrismaSchemaOptions,
): string {
  if (column.primaryKey) return options.ids === 'serial' ? ' @id @default(autoincrement())' : ' @id'
  const own = tableKeys(table).find(
    (key) => key.unique && key.columns.length === 1 && key.columns[0] === column.name,
  )
  const unique = own && !isPartial(table, own, options) ? ' @unique' : ''
  return `${unique}${defaultValue(table, column, options)}`
}

function scalarLine(
  table: TableDefinition,
  column: ColumnDefinition,
  options: PrismaSchemaOptions,
): string {
  const optional = column.required || column.primaryKey ? '' : '?'
  const type = `${scalarType(column, options)}${optional}`
  return `  ${column.name} ${type}${attributes(table, column, options)}${nativeType(table, column, options)}`
}

function keyLines(table: TableDefinition, options: PrismaSchemaOptions): string[] {
  return tableKeys(table).flatMap((key) => {
    const columns = `[${key.columns.join(', ')}]`
    if (!key.unique) return [`  @@index(${columns})`]
    if (isPartial(table, key, options)) {
      const filter = optionalColumns(table, key).map((name) => `[${name}] IS NOT NULL`)
      return [`  @@unique(${columns}, where: raw("${filter.join(' AND ')}"))`]
    }
    return key.columns.length === 1 ? [] : [`  @@unique(${columns})`]
  })
}

/** SQL Server has no RESTRICT; NoAction refuses the delete in the same way. */
function onDelete(action: keyof typeof ON_DELETE, options: PrismaSchemaOptions): string {
  return action === 'restrict' && options.provider === 'sqlserver' ? 'NoAction' : ON_DELETE[action]
}

/** The relation field for a reference column: `userId` gives `user`. */
export function relationField(column: ColumnDefinition, table: TableDefinition): string {
  const base = column.name.replace(/_?id$/i, '')
  const taken = table.columns.some((other) => other.name === base)
  return base && !taken ? base : `${column.name}Ref`
}

function relationName(table: TableDefinition, column: ColumnDefinition): string {
  return `${table.name}_${column.name}`
}

function modelBlock(
  table: TableDefinition,
  all: readonly TableDefinition[],
  options: PrismaSchemaOptions,
): string {
  const lines = table.columns.map((column) => scalarLine(table, column, options))
  for (const column of table.columns) {
    const target = column.references
    if (!target) continue
    const optional = column.required ? '' : '?'
    lines.push(
      `  ${relationField(column, table)} ${modelName(target.table)}${optional} @relation("${relationName(table, column)}", fields: [${column.name}], references: [${target.column}], onDelete: ${onDelete(target.onDelete, options)}${options.provider === 'sqlserver' ? ', onUpdate: NoAction' : ''})`,
    )
  }
  for (const other of all)
    for (const column of other.columns)
      if (column.references?.table === table.name)
        lines.push(
          `  ${relationName(other, column)} ${modelName(other.name)}[] @relation("${relationName(other, column)}")`,
        )
  lines.push('', ...keyLines(table, options), `  @@map("${table.name}")`)
  if (options.schema) lines.push(`  @@schema("${options.schema}")`)
  return `model ${modelName(table.name)} {\n${lines.join('\n')}\n}`
}

/**
 * Writes Prisma models for Authward's tables. Field names match the database
 * columns, and each model maps to its table, so the models drop into an existing
 * schema. `npx @authward/cli generate --adapter prisma` writes this to a file. On SQL Server, unique
 * optional columns need `previewFeatures = ["partialIndexes"]` in your generator block.
 */
export function generatePrismaSchema(
  tables: readonly TableDefinition[],
  options: PrismaSchemaOptions,
): string {
  const wanted = options.provider === 'sqlserver' ? withSingleCascades(tables) : tables
  return `${wanted.map((table) => modelBlock(table, wanted, options)).join('\n\n')}\n`
}
