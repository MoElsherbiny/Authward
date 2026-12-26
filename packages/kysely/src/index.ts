/**
 * @authward/kysely: the Kysely adapter for Authward, for PostgreSQL, MySQL,
 * SQLite and SQL Server, with migrations that create the tables Authward needs.
 * @packageDocumentation
 */

export type { KyselyDatabaseType } from './database-type'
export { type ExistingKey, type ExistingTable, schemaSnapshot } from './introspect'
export { type KyselyAdapter, type KyselyAdapterOptions, kyselyAdapter } from './kysely-adapter'
export {
  generateSchemaSQL,
  getMigrations,
  type MigrationOptions,
  type MigrationPlan,
  type SchemaSqlOptions,
} from './migrations'
