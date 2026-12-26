import {
  type Adapter,
  type AdapterCapabilities,
  AuthwardError,
  createAdapter,
} from '@authward/core'
import { type DrizzleLike, drizzleDriver } from './drizzle-driver'
import { type DrizzleProvider, runtimeTables } from './runtime-tables'
import { mapTables, schemaProblems } from './table-map'

/** The Drizzle adapter. `provider` tells the CLI which schema to write. */
export type DrizzleAdapter = Adapter & {
  readonly provider: DrizzleProvider
  readonly databaseSchema?: string
  /** What the passed `schema` lacks. Empty when it is complete, or when none was passed. */
  schemaProblems(): readonly string[]
}

/** Settings for {@link drizzleAdapter}. */
export interface DrizzleAdapterOptions {
  /** `pg` for PostgreSQL, `mysql` for MySQL, `sqlite` for SQLite, libSQL and Cloudflare D1. */
  readonly provider: DrizzleProvider
  /**
   * Your Drizzle schema, for example `import * as schema from './db/schema'`. Tables are
   * found by their database name. Leave it out and the adapter builds the tables itself,
   * with the column types that `npx @authward/cli generate` writes.
   */
  readonly schema?: Readonly<Record<string, unknown>>
  /**
   * Set `false` for drivers without interactive transactions, such as Cloudflare D1
   * and Neon HTTP. Default `true`. With a synchronous SQLite driver, such as better-sqlite3 or
   * `bun:sqlite`, other queries of this adapter wait while a transaction is open.
   */
  readonly transactions?: boolean
  /**
   * The PostgreSQL schema that holds the tables, such as `auth`, when you leave out `schema`.
   * Default: the schema of the connection, usually `public`.
   */
  readonly databaseSchema?: string
}

/** Set by the CLI while it loads an auth file, so `generate` can fix an outdated schema. */
const schemaCheckOff = (): boolean => Symbol.for('authward.cli') in globalThis

// Drizzle maps dates, booleans and JSON in its own column types. SQLite keeps dates as
// ISO text, the same layout the Kysely adapter uses, so one database works with both.
const CAPABILITIES: Readonly<Record<DrizzleProvider, AdapterCapabilities>> = {
  pg: { dates: true, booleans: true, json: true },
  mysql: { dates: true, booleans: true, json: true },
  sqlite: { booleans: true, json: true },
}

/**
 * An adapter for Drizzle ORM on PostgreSQL, MySQL, SQLite or Cloudflare D1. Every
 * query goes through Drizzle's query builder, so every value is a bound parameter.
 * @example
 * import * as schema from './db/auth-schema'
 * const auth = createAuth({ database: drizzleAdapter(db, { provider: 'pg', schema }) })
 */
export function drizzleAdapter(db: object, options: DrizzleAdapterOptions): DrizzleAdapter {
  const { schema, databaseSchema } = options
  let problems: readonly string[] = []
  const adapter = createAdapter({
    id: 'drizzle',
    capabilities: CAPABILITIES[options.provider],
    driver: (setup) => {
      problems = schema ? schemaProblems(setup.tables, schema) : []
      if (problems[0] && !schemaCheckOff())
        throw new AuthwardError('INVALID_OPTIONS', {
          message: `Invalid option "schema": ${problems.slice(0, 5).join(', ')}. Run "npx @authward/cli generate".`,
        })
      const tables = mapTables(
        setup.tables,
        schema ??
          Object.fromEntries(
            runtimeTables(setup.tables, options.provider, setup.ids, databaseSchema),
          ),
      )
      return drizzleDriver(db as DrizzleLike, {
        provider: options.provider,
        tables,
        transactions: options.transactions ?? true,
      })
    },
  })
  return Object.assign(adapter, {
    provider: options.provider,
    schemaProblems: () => problems,
    ...(databaseSchema ? { databaseSchema } : {}),
  })
}
