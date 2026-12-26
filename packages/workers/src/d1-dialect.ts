import {
  type CompiledQuery,
  type DatabaseConnection,
  type DatabaseIntrospector,
  type Dialect,
  type DialectAdapter,
  type Driver,
  type Kysely,
  type QueryCompiler,
  type QueryResult,
  SqliteAdapter,
  SqliteIntrospector,
  SqliteQueryCompiler,
} from 'kysely'
import type { D1DatabaseLike } from './bindings'

const NO_TRANSACTIONS = 'D1 has no interactive transactions. Pass `transactions: false`.'

class D1Connection implements DatabaseConnection {
  constructor(private readonly db: D1DatabaseLike) {}

  async executeQuery<R>(query: CompiledQuery): Promise<QueryResult<R>> {
    const result = await this.db
      .prepare(query.sql)
      .bind(...query.parameters)
      .all<R>()
    const changes = result.meta?.changes ?? 0
    const lastRowId = result.meta?.last_row_id
    return {
      rows: result.results ?? [],
      numAffectedRows: BigInt(changes),
      ...(changes > 0 && typeof lastRowId === 'number' ? { insertId: BigInt(lastRowId) } : {}),
    }
  }

  // biome-ignore lint/correctness/useYield: D1 can't stream, so this only throws.
  async *streamQuery<R>(): AsyncIterableIterator<QueryResult<R>> {
    throw new Error('D1 does not stream query results.')
  }
}

class D1Driver implements Driver {
  constructor(private readonly db: D1DatabaseLike) {}
  async init(): Promise<void> {}
  async acquireConnection(): Promise<DatabaseConnection> {
    return new D1Connection(this.db)
  }
  async beginTransaction(): Promise<void> {
    throw new Error(NO_TRANSACTIONS)
  }
  async commitTransaction(): Promise<void> {
    throw new Error(NO_TRANSACTIONS)
  }
  async rollbackTransaction(): Promise<void> {
    throw new Error(NO_TRANSACTIONS)
  }
  async releaseConnection(): Promise<void> {}
  async destroy(): Promise<void> {}
}

/**
 * A Kysely dialect for Cloudflare D1. Every value is sent as a bound parameter.
 * @example
 * const db = new Kysely({ dialect: new D1Dialect(env.DB) })
 */
export class D1Dialect implements Dialect {
  constructor(private readonly database: D1DatabaseLike) {}
  createAdapter(): DialectAdapter {
    // Read by getMigrations, which then runs each statement on its own.
    return Object.assign(new SqliteAdapter(), { supportsTransactions: false })
  }
  createDriver(): Driver {
    return new D1Driver(this.database)
  }
  createQueryCompiler(): QueryCompiler {
    return new SqliteQueryCompiler()
  }
  createIntrospector(db: Kysely<never>): DatabaseIntrospector {
    return new SqliteIntrospector(db)
  }
}
