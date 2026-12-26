import { DatabaseSync } from 'node:sqlite'
import type { SqliteDatabase } from 'kysely'

/** A Kysely SQLite database backed by Node's built-in `node:sqlite`, for tests. */
export function nodeSqlite(): SqliteDatabase {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  return {
    close: () => db.close(),
    prepare(source) {
      const statement = db.prepare(source)
      const params = (values: readonly unknown[]) => values as never[]
      return {
        reader: statement.columns().length > 0,
        all: (values) => statement.all(...params(values)),
        run: (values) => statement.run(...params(values)),
        iterate: (values) => statement.iterate(...params(values)),
      }
    },
  }
}
