import { type Adapter, AuthwardError, createAdapter } from '@authward/core'
import type { Kysely } from 'kysely'
import { type AnyKysely, CAPABILITIES, type KyselyDatabaseType } from './database-type'
import { kyselyDriver } from './kysely-driver'

/** Settings for {@link kyselyAdapter}. */
export interface KyselyAdapterOptions {
  /** Which database the Kysely instance talks to. */
  readonly type: KyselyDatabaseType
  /**
   * Set `false` for databases without interactive transactions, such as Cloudflare D1.
   * Authward then runs each step on its own. Default true.
   */
  readonly transactions?: boolean
  /**
   * The PostgreSQL or SQL Server schema that holds the tables, such as `auth`. It must exist.
   * Default: the schema of the connection, usually `public` or `dbo`.
   */
  readonly schema?: string
}

/** A Kysely adapter. It keeps the Kysely instance and type so the CLI can migrate. */
export interface KyselyAdapter extends Adapter {
  readonly kysely: AnyKysely
  readonly type: KyselyDatabaseType
  readonly schema?: string
  readonly transactions: boolean
}

/**
 * An adapter for any database Kysely supports: PostgreSQL, MySQL, SQLite (including
 * Cloudflare D1 through a D1 dialect) and SQL Server. Every value is a bound parameter.
 * Create the tables with `npx @authward/cli migrate`, or with {@link getMigrations}.
 * @example
 * const db = new Kysely({ dialect: new PostgresDialect({ pool }) })
 * const auth = createAuth({ database: kyselyAdapter(db, { type: 'postgres' }) })
 */
export function kyselyAdapter<Database>(
  db: Kysely<Database>,
  options: KyselyAdapterOptions,
): KyselyAdapter {
  const kysely = db as unknown as AnyKysely
  const { type, schema, transactions = true } = options
  if (!(type in CAPABILITIES))
    throw new AuthwardError('INVALID_OPTIONS', {
      message: `Invalid option "type" for kyselyAdapter: use ${Object.keys(CAPABILITIES).join(', ')}.`,
    })
  const scoped = schema ? kysely.withSchema(schema) : kysely
  const adapter = createAdapter({
    id: 'kysely',
    capabilities: CAPABILITIES[type],
    driver: () => {
      const driver = { ...kyselyDriver(scoped, type), close: () => kysely.destroy() }
      if (transactions) return driver
      const { transaction: _unused, ...rest } = driver
      return rest
    },
  })
  return Object.assign(adapter, { kysely, type, transactions, ...(schema ? { schema } : {}) })
}
