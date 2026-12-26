import {
  type ColumnDefinition,
  type TableDefinition,
  type TableKey,
  tableKeys,
  withSingleCascades,
} from '@authward/core'
import {
  DummyDriver,
  Kysely,
  MssqlAdapter,
  MssqlIntrospector,
  MssqlQueryCompiler,
  MysqlAdapter,
  MysqlIntrospector,
  MysqlQueryCompiler,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
} from 'kysely'
import type { AnyKysely, KyselyDatabaseType, LooseDatabase } from './database-type'
import { type ExistingTable, existingTables } from './introspect'
import { type SchemaChanges, schemaStatements } from './statements'

/** What {@link getMigrations} needs to know. */
export interface MigrationOptions {
  /** The database the migrations are for: Postgres, MySQL, SQLite or SQL Server. */
  readonly type: KyselyDatabaseType
  /** Every table Authward needs, from `toTables(auth.schema)`. */
  readonly tables: readonly TableDefinition[]
  /** `serial` when the database makes ids. Default `string`. */
  readonly ids?: 'string' | 'serial'
  /** The PostgreSQL or SQL Server schema for the tables. Default: the connection's own. */
  readonly schema?: string
  /**
   * Set `false` when the database can't run the changes in one transaction, such as Cloudflare
   * D1. Default true, except on MySQL, which commits after every schema change, and on D1
   * through `D1Dialect` from `@authward/workers`.
   */
  readonly transactions?: boolean
}

/** What {@link generateSchemaSQL} needs to know. */
export interface SchemaSqlOptions extends Omit<MigrationOptions, 'transactions'> {
  /** Tables that are already there, from {@link schemaSnapshot}. Only what they lack is written. */
  readonly existing?: readonly ExistingTable[]
}

/** The changes that bring a database up to date. */
export interface MigrationPlan {
  /** Tables that do not exist yet. */
  readonly toCreate: readonly TableDefinition[]
  /** Columns missing from tables that exist. */
  readonly toAdd: readonly {
    readonly table: string
    readonly columns: readonly ColumnDefinition[]
  }[]
  /** Unique constraints and indexes missing from tables that exist. */
  readonly toIndex: readonly { readonly table: string; readonly keys: readonly TableKey[] }[]
  /** The SQL that {@link MigrationPlan.run} would run, one statement per entry. */
  compile(): string[]
  /** Runs every statement, in order, in one transaction where the database allows it. */
  run(): Promise<void>
}

function hasKey(existing: ExistingTable, key: TableKey): boolean {
  return existing.keys.some((other) =>
    key.unique
      ? other.unique &&
        other.columns.length === key.columns.length &&
        key.columns.every((column) => other.columns.includes(column))
      : key.columns.every((column, index) => other.columns[index] === column),
  )
}

function missing(
  existing: readonly ExistingTable[],
  { tables, type }: Pick<MigrationOptions, 'tables' | 'type'>,
): SchemaChanges {
  const byName = new Map(existing.map((table) => [table.name, table]))
  const wanted = type === 'mssql' ? withSingleCascades(tables) : tables
  return {
    toCreate: wanted.filter((table) => !byName.has(table.name)),
    toAdd: wanted.flatMap((table) => {
      const found = byName.get(table.name)
      const columns = table.columns.filter((column) => !found?.columns.includes(column.name))
      return found && columns.length > 0 ? [{ table, columns }] : []
    }),
    toIndex: wanted.flatMap((table) => {
      const found = byName.get(table.name)
      const keys = tableKeys(table).filter((key) => !found || !hasKey(found, key))
      return keys.length > 0 ? [{ table, keys }] : []
    }),
  }
}

/** MySQL commits after every schema change, and a dialect can say that it has no transactions. */
function canRollBack(db: AnyKysely, type: KyselyDatabaseType): boolean {
  const adapter = db.getExecutor().adapter as { readonly supportsTransactions?: boolean }
  return type !== 'mysql' && adapter.supportsTransactions !== false
}

/**
 * Compares the database with the tables Authward needs and returns the changes: missing
 * tables, columns, unique constraints and indexes. It never drops or alters what is there, and
 * a run that failed half-way can be run again.
 * @example
 * const plan = await getMigrations(db, { type: 'postgres', tables: toTables(auth.schema) })
 * await plan.run()
 */
export async function getMigrations<Database>(
  db: Kysely<Database>,
  options: MigrationOptions,
): Promise<MigrationPlan> {
  const kysely = db as unknown as AnyKysely
  const { type, schema, ids = 'string' } = options
  const names = options.tables.map((table) => table.name)
  const changes = missing(await existingTables(kysely, type, names, schema), options)
  const statements = (on: AnyKysely) =>
    schemaStatements(schema ? on.withSchema(schema) : on, changes, { type, ids })
  const run = async (on: AnyKysely): Promise<void> => {
    for (const statement of statements(on)) await statement.execute()
  }
  return {
    toCreate: changes.toCreate,
    toAdd: changes.toAdd.map(({ table, columns }) => ({ table: table.name, columns })),
    toIndex: changes.toIndex
      .filter(({ table }) => !changes.toCreate.includes(table))
      .map(({ table, keys }) => ({ table: table.name, keys })),
    compile: () => statements(kysely).map((statement) => `${statement.compile().sql};`),
    run: () =>
      (options.transactions ?? canRollBack(kysely, type))
        ? kysely.transaction().execute(run)
        : run(kysely),
  }
}

const OFFLINE = {
  postgres: [PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler],
  mysql: [MysqlAdapter, MysqlIntrospector, MysqlQueryCompiler],
  sqlite: [SqliteAdapter, SqliteIntrospector, SqliteQueryCompiler],
  mssql: [MssqlAdapter, MssqlIntrospector, MssqlQueryCompiler],
} as const

/**
 * The SQL that creates every table, without a database connection. With `existing`, it is only
 * what those tables lack, for tools that apply plain SQL files, such as Wrangler for D1.
 */
export function generateSchemaSQL(options: SchemaSqlOptions): string[] {
  const { type, schema, ids = 'string', existing = [] } = options
  const [Adapter, Introspector, Compiler] = OFFLINE[type]
  const offline = new Kysely<LooseDatabase>({
    dialect: {
      createAdapter: () => new Adapter(),
      createDriver: () => new DummyDriver(),
      createIntrospector: (instance) => new Introspector(instance),
      createQueryCompiler: () => new Compiler(),
    },
  })
  const db = schema ? offline.withSchema(schema) : offline
  return schemaStatements(db, missing(existing, options), { type, ids }).map(
    (statement) => `${statement.compile().sql};`,
  )
}
