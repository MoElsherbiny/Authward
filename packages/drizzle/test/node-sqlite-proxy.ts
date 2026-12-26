import { DatabaseSync } from 'node:sqlite'
import { drizzle } from 'drizzle-orm/sqlite-proxy'

/** A Drizzle SQLite database over Node's built-in `node:sqlite`, for tests. */
export function nodeSqliteDrizzle(): { db: ReturnType<typeof drizzle>; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:')
  raw.exec('PRAGMA foreign_keys = ON')
  const db = drizzle(async (query, params, method) => {
    const statement = raw.prepare(query)
    const values = params as never[]
    if (method === 'run') {
      statement.run(...values)
      return { rows: [] }
    }
    const rows = statement.all(...values).map((row) => Object.values(row as object))
    return { rows: method === 'get' ? (rows[0] ?? []) : rows }
  })
  return { db, raw }
}
