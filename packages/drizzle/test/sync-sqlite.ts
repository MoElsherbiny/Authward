import { DatabaseSync } from 'node:sqlite'
import { BetterSQLiteSession } from 'drizzle-orm/better-sqlite3/session'
import { NoopLogger } from 'drizzle-orm/logger'
import { BaseSQLiteDatabase, SQLiteSyncDialect } from 'drizzle-orm/sqlite-core'

/**
 * Drizzle's own better-sqlite3 session over Node's built-in SQLite, which needs no native build.
 * `transaction` refuses a promise, as better-sqlite3 does.
 */
export function syncSqliteDrizzle() {
  const raw = new DatabaseSync(':memory:')
  raw.exec('PRAGMA foreign_keys = ON')
  const client = {
    prepare(source: string) {
      const statement = raw.prepare(source)
      const result = {
        run: (...values: never[]) => statement.run(...values),
        all: (...values: never[]) => statement.all(...values),
        get: (...values: never[]) => statement.get(...values),
        raw: () => {
          const rows = raw.prepare(source)
          rows.setReturnArrays(true)
          return {
            all: (...values: never[]) => rows.all(...values),
            get: (...values: never[]) => rows.get(...values),
          }
        },
      }
      return result
    },
    transaction: (run: (...values: unknown[]) => unknown) => {
      const start = (...values: unknown[]) => {
        raw.exec('BEGIN')
        const result = run(...values)
        raw.exec(result instanceof Promise ? 'ROLLBACK' : 'COMMIT')
        if (result instanceof Promise)
          throw new TypeError('Transaction function cannot return a promise')
        return result
      }
      return Object.assign(start, { deferred: start })
    },
  }
  const dialect = new SQLiteSyncDialect()
  const session = new BetterSQLiteSession(client as never, dialect, undefined, {
    logger: new NoopLogger(),
  })
  const db = new BaseSQLiteDatabase('sync', dialect, session as never, undefined)
  return { db: Object.assign(db, { $client: client }), raw }
}
