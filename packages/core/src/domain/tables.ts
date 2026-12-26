import { AuthwardError } from './errors'
import type { FieldDefinition, FieldType, ModelDefinition, SchemaDescription } from './schema'

/** One column of a table, with its database name and its field name in Authward. */
export interface ColumnDefinition {
  /** The column name in the database. */
  readonly name: string
  /** The field name Authward uses. */
  readonly field: string
  readonly type: FieldType
  readonly required: boolean
  readonly unique: boolean
  readonly index: boolean
  /** True for the `id` column and for columns that point at another table's id. */
  readonly isId: boolean
  readonly primaryKey: boolean
  /** The value the database fills in, for fields with a fixed default. */
  readonly defaultValue?: string | number | boolean
  /** The length of a key column in MySQL and SQL Server, when it isn't 255 characters. */
  readonly maxLength?: number
  readonly references?: {
    readonly table: string
    readonly column: string
    readonly onDelete: 'cascade' | 'set null' | 'restrict'
  }
}

/** Several columns that are unique, or looked up, together. */
export interface CompositeKey {
  /** The name of the constraint or index, at most 63 characters. */
  readonly name: string
  readonly columns: readonly string[]
}

/** One table as the database sees it. Adapters and the CLI work from this. */
export interface TableDefinition {
  /** The model name Authward uses, such as `user`. */
  readonly model: string
  /** The table or collection name. */
  readonly name: string
  /** Every column, `id` first. */
  readonly columns: readonly ColumnDefinition[]
  readonly uniques?: readonly CompositeKey[]
  readonly indexes?: readonly CompositeKey[]
}

const idColumn: ColumnDefinition = {
  name: 'id',
  field: 'id',
  type: 'string',
  required: true,
  unique: true,
  index: false,
  isId: true,
  primaryKey: true,
}

/** A fixed default the database can fill in: text, a number or a boolean of the column's type. */
const isStatic = (type: FieldType, value: unknown): value is string | number | boolean =>
  typeof value === type && (typeof value !== 'number' || Number.isFinite(value))

/** Names stay under the 63 characters PostgreSQL keeps, with a short hash when cut. */
export function keyName(
  table: string,
  columns: readonly string[],
  suffix: 'key' | 'idx' | 'fkey',
): string {
  const full = [table, ...columns, suffix].join('_')
  if (full.length <= 63) return full
  let hash = 5381
  for (const char of full) hash = (hash * 33 + (char.codePointAt(0) ?? 0)) >>> 0
  return `${full.slice(0, 50)}_${hash.toString(36)}_${suffix}`
}

function keysOf(
  definition: ModelDefinition,
  sets: readonly (readonly string[])[] | undefined,
  suffix: 'key' | 'idx',
): CompositeKey[] {
  return (sets ?? []).map((fields) => {
    const columns = fields.map((field) => {
      const spec = definition.fields[field]
      if (!spec)
        throw new AuthwardError('INVALID_OPTIONS', {
          message: `The model "${definition.modelName}" has a key on "${field}", which is not a field.`,
        })
      return spec.fieldName ?? field
    })
    return { name: keyName(definition.modelName, columns, suffix), columns }
  })
}

/** The table and column a field points at, when the schema has that model. */
function referenceOf(
  schema: SchemaDescription,
  spec: FieldDefinition,
): Pick<ColumnDefinition, 'references'> {
  const target = spec.references && schema[spec.references.model]
  if (!spec.references || !target) return {}
  const { field, onDelete = 'cascade' } = spec.references
  return {
    references: {
      table: target.modelName,
      column: target.fields[field]?.fieldName ?? field,
      onDelete,
    },
  }
}

function tableFor(schema: SchemaDescription, model: string): TableDefinition {
  const definition = schema[model]
  if (!definition)
    throw new AuthwardError('INTERNAL_ERROR', { message: `Unknown model "${model}".` })
  const columns: ColumnDefinition[] = [idColumn]
  for (const [field, spec] of Object.entries(definition.fields)) {
    columns.push({
      name: spec.fieldName ?? field,
      field,
      type: spec.type,
      required: spec.required !== false,
      unique: spec.unique === true,
      index: spec.index === true,
      isId: spec.references?.field === 'id',
      primaryKey: false,
      ...(spec.maxLength === undefined ? {} : { maxLength: spec.maxLength }),
      ...(isStatic(spec.type, spec.defaultValue) ? { defaultValue: spec.defaultValue } : {}),
      ...referenceOf(schema, spec),
    })
  }
  const uniques = keysOf(definition, definition.uniques, 'key')
  const indexes = keysOf(definition, definition.indexes, 'idx')
  return {
    model,
    name: definition.modelName,
    columns,
    ...(uniques.length > 0 ? { uniques } : {}),
    ...(indexes.length > 0 ? { indexes } : {}),
  }
}

/**
 * Turns a schema into tables, ordered so a table comes after every table it points at.
 * Migrations can create them in this order.
 */
export function toTables(schema: SchemaDescription): TableDefinition[] {
  const ordered: TableDefinition[] = []
  const visiting = new Set<string>()
  const visit = (model: string): void => {
    if (ordered.some((table) => table.model === model) || visiting.has(model)) return
    visiting.add(model)
    for (const spec of Object.values(schema[model]?.fields ?? {})) {
      if (spec.references && spec.references.model !== model && schema[spec.references.model])
        visit(spec.references.model)
    }
    ordered.push(tableFor(schema, model))
  }
  for (const model of Object.keys(schema)) visit(model)
  return ordered
}
