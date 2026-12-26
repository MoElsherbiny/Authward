import type { SqliteDatabase } from 'kysely'

/** What Kysely needs from a prepared statement, as each runtime's driver has it. */
interface Statement {
  all(...values: unknown[]): unknown[]
  run(...values: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint }
  iterate(...values: unknown[]): IterableIterator<unknown>
}

function forKysely<T extends Statement>(
  db: { prepare(sql: string): T; close(): void },
  columns: (statement: T) => number,
  finish: (statement: T) => void = () => {},
): SqliteDatabase {
  return {
    close: () => db.close(),
    prepare(sql) {
      const statement = db.prepare(sql)
      // Kysely prepares again for each query, so a statement is done once it has run.
      const finished = <R>(result: R): R => {
        finish(statement)
        return result
      }
      return {
        reader: columns(statement) > 0,
        all: (values) => finished(statement.all(...values)),
        run: (values) => finished(statement.run(...values)),
        iterate: (values) => statement.iterate(...values),
      }
    },
  }
}

/** Opens a SQLite file with the driver the runtime has: `bun:sqlite`, or `node:sqlite`. */
export async function openSqlite(path: string): Promise<SqliteDatabase> {
  if ('Bun' in globalThis) {
    const { Database } = await import('bun:sqlite')
    const db = new Database(path)
    db.run('PRAGMA foreign_keys = ON')
    // Bun keeps the file open while any statement is, even after `close`.
    return forKysely(
      db,
      (statement) => statement.columnNames.length,
      (statement) => statement.finalize(),
    )
  }
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(path, { enableForeignKeyConstraints: true })
  return forKysely(db as never, (statement: Statement & { columns(): unknown[] }) => {
    return statement.columns().length
  })
}
