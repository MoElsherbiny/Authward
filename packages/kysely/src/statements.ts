import { type ColumnDefinition, keyName, type TableDefinition, type TableKey } from '@authward/core'
import { type ColumnDefinitionBuilder, type CompiledQuery, sql } from 'kysely'
import { columnType, defaultSql } from './column-types'
import type { AnyKysely, KyselyDatabaseType } from './database-type'

/** What is missing from the database. */
export interface SchemaChanges {
  readonly toCreate: readonly TableDefinition[]
  readonly toAdd: readonly {
    readonly table: TableDefinition
    readonly columns: readonly ColumnDefinition[]
  }[]
  readonly toIndex: readonly {
    readonly table: TableDefinition
    readonly keys: readonly TableKey[]
  }[]
}

/** A statement that can be printed or run. */
export interface Statement {
  compile(): CompiledQuery
  execute(): Promise<unknown>
}

/** What a statement needs to know about the database. */
export interface StatementOptions {
  readonly type: KyselyDatabaseType
  readonly ids: 'string' | 'serial'
}

const optionalColumns = (table: TableDefinition, key: TableKey): string[] =>
  key.columns.filter((name) => !table.columns.find((column) => column.name === name)?.required)

/** SQL Server counts every NULL as the same value, so its uniques on optional columns skip them. */
const needsFilter = (table: TableDefinition, key: TableKey, type: KyselyDatabaseType): boolean =>
  type === 'mssql' && key.unique && optionalColumns(table, key).length > 0

/** Whether a unique is written on its column instead of as an index of its own. */
const isInline = (table: TableDefinition, key: TableKey, type: KyselyDatabaseType): boolean =>
  key.unique && key.columns.length === 1 && !needsFilter(table, key, type)

// SQL Server has no RESTRICT; NO ACTION refuses the delete in the same way.
const onDelete = (column: ColumnDefinition, type: KyselyDatabaseType) => {
  const action = column.references?.onDelete ?? 'cascade'
  return action === 'restrict' && type === 'mssql' ? ('no action' as const) : action
}

/** Builds the statements for one database. */
export function schemaStatements(
  db: AnyKysely,
  changes: SchemaChanges,
  { type, ids }: StatementOptions,
): Statement[] {
  const typeOf = (table: TableDefinition, spec: ColumnDefinition) =>
    sql.raw(columnType(table, spec, type, ids))

  const primaryKey = (builder: ColumnDefinitionBuilder): ColumnDefinitionBuilder => {
    const key = builder.primaryKey()
    if (ids === 'string') return key.notNull()
    if (type === 'postgres') return key.generatedByDefaultAsIdentity()
    return type === 'mssql' ? key.identity() : key.autoIncrement()
  }
  const column = (
    builder: ColumnDefinitionBuilder,
    table: TableDefinition,
    spec: ColumnDefinition,
  ): ColumnDefinitionBuilder => {
    if (spec.primaryKey) return primaryKey(builder)
    let result = spec.required ? builder.notNull() : builder
    const value = defaultSql(table, spec, type)
    if (value !== undefined) result = result.defaultTo(sql.raw(value))
    const target = spec.references
    // MySQL before 9.0 reads a reference on a column and ignores it, so it gets a constraint.
    if (!target || type === 'mysql') return result
    return result.references(`${target.table}.${target.column}`).onDelete(onDelete(spec, type))
  }

  const createTable = (table: TableDefinition, keys: readonly TableKey[]): Statement => {
    const inline = new Set(
      keys.filter((key) => isInline(table, key, type)).map((key) => key.columns[0]),
    )
    let create = db.schema.createTable(table.name)
    for (const spec of table.columns)
      create = create.addColumn(spec.name, typeOf(table, spec), (builder) => {
        const built = column(builder, table, spec)
        return inline.has(spec.name) ? built.unique() : built
      })
    if (type !== 'mysql') return create
    for (const spec of table.columns.filter((item) => item.references))
      create = create.addForeignKeyConstraint(
        keyName(table.name, [spec.name], 'fkey'),
        [spec.name as never],
        spec.references?.table ?? '',
        [spec.references?.column ?? ''],
        (constraint) => constraint.onDelete(onDelete(spec, type)),
      )
    return create
  }

  // Rows that exist get the default, so a filter on a new column finds them. A column without
  // a default stays nullable, since those rows have no value for it.
  const addColumn = (table: TableDefinition, spec: ColumnDefinition): Statement[] => {
    const { defaultValue, ...bare } = spec
    const usable = spec.references ? undefined : defaultSql(table, spec, type)
    const loose: ColumnDefinition =
      usable === undefined || defaultValue === undefined
        ? { ...bare, required: false }
        : { ...bare, defaultValue }
    const add = db.schema
      .alterTable(table.name)
      .addColumn(spec.name, typeOf(table, spec), (builder) => {
        const built = column(builder, table, loose)
        // SQL Server leaves existing rows NULL in a nullable column unless told otherwise.
        return type === 'mssql' && usable !== undefined && !loose.required
          ? built.modifyEnd(sql`with values`)
          : built
      })
    if (type !== 'mysql' || !spec.references) return [add]
    const reference = db.schema
      .alterTable(table.name)
      .addForeignKeyConstraint(
        keyName(table.name, [spec.name], 'fkey'),
        [spec.name],
        spec.references.table,
        [spec.references.column],
      )
      .onDelete(onDelete(spec, type))
    return [add, reference]
  }

  const createKey = (table: TableDefinition, key: TableKey): Statement => {
    const index = db.schema
      .createIndex(key.name)
      .on(table.name)
      .columns([...key.columns])
    if (!key.unique) return index
    if (!needsFilter(table, key, type)) return index.unique()
    return optionalColumns(table, key).reduce(
      (query, name) => query.where(sql.ref(name), 'is not', null),
      index.unique(),
    )
  }

  // Each table's indexes follow it at once, so a run that stops half-way leaves whole tables.
  return [
    ...changes.toCreate.flatMap((table) => {
      const keys = changes.toIndex.find((entry) => entry.table === table)?.keys ?? []
      const separate = keys.filter((key) => !isInline(table, key, type))
      return [createTable(table, keys), ...separate.map((key) => createKey(table, key))]
    }),
    ...changes.toAdd.flatMap(({ table, columns }) =>
      columns.flatMap((spec) => addColumn(table, spec)),
    ),
    ...changes.toIndex
      .filter(({ table }) => !changes.toCreate.includes(table))
      .flatMap(({ table, keys }) => keys.map((key) => createKey(table, key))),
  ]
}
