import { type TableDefinition, tableKeys } from '@authward/core'
import { type RawBuilder, sql } from 'kysely'
import type { AnyKysely, KyselyDatabaseType } from './database-type'

/** A unique constraint or index a table already has. */
export interface ExistingKey {
  readonly columns: readonly string[]
  readonly unique: boolean
}

/** A table that already exists, with what matters for finding what is missing. */
export interface ExistingTable {
  readonly name: string
  readonly columns: readonly string[]
  readonly keys: readonly ExistingKey[]
}

/**
 * Describes tables as they will be once created. Save it as JSON next to your SQL files and
 * pass it to {@link generateSchemaSQL} as `existing`, to get only what changed since.
 */
export function schemaSnapshot(tables: readonly TableDefinition[]): ExistingTable[] {
  return tables.map((table) => ({
    name: table.name,
    columns: table.columns.map((column) => column.name),
    keys: tableKeys(table).map(({ columns, unique }) => ({ columns, unique })),
  }))
}

interface KeyRow {
  readonly tab: string
  readonly uniq: unknown
  /** A partial index covers only some rows, so it does not count. */
  readonly part: unknown
  readonly cols: string | null
}

const KEYS: Readonly<
  Record<Exclude<KyselyDatabaseType, 'sqlite'>, (schema: string) => RawBuilder<KeyRow>>
> = {
  postgres: (schema) => sql<KeyRow>`
    select c.relname as tab, ix.indisunique as uniq, ix.indpred is not null as part,
      (select string_agg(a.attname, ',' order by k.ord)
        from unnest(ix.indkey::int2[]) with ordinality as k(att, ord)
        join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = k.att) as cols
    from pg_index ix
    join pg_class c on c.oid = ix.indrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = ${schema} and ix.indisvalid`,
  mysql: () => sql<KeyRow>`
    select table_name as tab, 1 - max(non_unique) as uniq, 0 as part,
      group_concat(column_name order by seq_in_index) as cols
    from information_schema.statistics
    where table_schema = database()
    group by table_name, index_name`,
  // A unique index on an optional column is always partial here: see `statements.ts`.
  mssql: (schema) => sql<KeyRow>`
    select t.name as tab, i.is_unique as uniq, 0 as part,
      (select string_agg(c.name, ',') within group (order by ic.key_ordinal)
        from sys.index_columns ic
        join sys.columns c on c.object_id = ic.object_id and c.column_id = ic.column_id
        where ic.object_id = i.object_id and ic.index_id = i.index_id
          and ic.is_included_column = 0) as cols
    from sys.indexes i
    join sys.tables t on t.object_id = i.object_id
    where t.schema_id = schema_id(${schema}) and i.type > 0`,
}

const isTrue = (value: unknown): boolean => value === true || Number(value) === 1

const toKey = (row: KeyRow): ExistingKey => ({
  columns: (row.cols ?? '').split(','),
  unique: isTrue(row.uniq),
})

/** SQLite is asked table by table: D1 refuses to describe its own internal tables. */
async function sqliteTables(db: AnyKysely, names: readonly string[]): Promise<ExistingTable[]> {
  const found: ExistingTable[] = []
  for (const name of names) {
    const columns = await sql<{ name: string }>`select name from pragma_table_info(${name})`
      .execute(db)
      .then((result) => result.rows.map((row) => row.name))
    if (columns.length === 0) continue
    const keys = await sql<KeyRow>`
      select ${name} as tab, l."unique" as uniq, l.partial as part,
        (select group_concat(name, ',')
          from (select name from pragma_index_info(l.name) order by seqno)) as cols
      from pragma_index_list(${name}) as l`.execute(db)
    found.push({ name, columns, keys: keys.rows.filter((row) => !isTrue(row.part)).map(toKey) })
  }
  return found
}

/** The schema that unqualified table names resolve to. MySQL has one per database. */
async function currentSchema(db: AnyKysely, type: KyselyDatabaseType): Promise<string> {
  if (type === 'mysql') return ''
  const query =
    type === 'mssql'
      ? sql<{ name: string }>`select schema_name() as name`
      : sql<{ name: string }>`select current_schema() as name`
  return (await query.execute(db)).rows[0]?.name ?? (type === 'mssql' ? 'dbo' : 'public')
}

/**
 * Reads the tables, columns and indexes the database already has, in one schema only: another
 * schema may hold tables with the same names, such as Supabase's `auth.users`.
 */
export async function existingTables(
  db: AnyKysely,
  type: KyselyDatabaseType,
  names: readonly string[],
  schema: string | undefined,
): Promise<ExistingTable[]> {
  if (type === 'sqlite') return sqliteTables(db, names)
  const wanted = schema ?? (await currentSchema(db, type))
  const tables = (await db.introspection.getTables()).filter(
    (table) =>
      names.includes(table.name) && !table.isView && (type === 'mysql' || table.schema === wanted),
  )
  const keys = (await KEYS[type](wanted).execute(db)).rows.filter((row) => !isTrue(row.part))
  return tables.map((table) => ({
    name: table.name,
    columns: table.columns.map((column) => column.name),
    keys: keys.filter((row) => row.tab === table.name).map(toKey),
  }))
}
