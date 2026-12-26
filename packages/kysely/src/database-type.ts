import type { AdapterCapabilities } from '@authward/core'
import type { Kysely } from 'kysely'

/** The databases the Kysely adapter supports. */
export type KyselyDatabaseType = 'postgres' | 'mysql' | 'sqlite' | 'mssql'

/** A table map loose enough for table and column names known only at run time. */
export type LooseDatabase = Record<string, Record<string, unknown>>

/** Any Kysely instance, whatever its typed database. */
export type AnyKysely = Kysely<LooseDatabase>

/** What each database stores without help from Authward. JSON is always sent as text. */
export const CAPABILITIES: Readonly<Record<KyselyDatabaseType, AdapterCapabilities>> = {
  postgres: { dates: true, booleans: true },
  mysql: { dates: true },
  sqlite: {},
  mssql: { dates: true, booleans: true },
}
