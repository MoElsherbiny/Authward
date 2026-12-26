import type { PGlite } from '@electric-sql/pglite'
import { Kysely, PostgresDialect } from 'kysely'

/**
 * Kysely on PGlite through the PostgreSQL dialect, which every version in the peer range has.
 * Kysely's own `PGliteDialect` came later than the lowest one.
 */
export function pgliteKysely<Tables>(pglite: PGlite): Kysely<Tables> {
  const client = {
    async query(text: string, values: readonly unknown[]) {
      const { rows, affectedRows, fields } = await pglite.query(text, [...values])
      const command = /^\s*(\w+)/.exec(text)?.[1]?.toUpperCase()
      return { command, rows, rowCount: affectedRows || rows.length, fields }
    },
    release: () => {},
  }
  const pool = { connect: async () => client, end: async () => {} }
  return new Kysely<Tables>({ dialect: new PostgresDialect({ pool: pool as never }) })
}
