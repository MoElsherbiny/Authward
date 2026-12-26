import { runAdapterSuite, suiteTables, withoutDatabase } from '@authward/test-utils'
import { Kysely, PostgresDialect, sql } from 'kysely'
import pg from 'pg'
import { kyselyAdapter } from '../src/kysely-adapter'
import { getMigrations } from '../src/migrations'

// Runs in CI against a PostgreSQL service. Set POSTGRES_URL to run it locally.
const url = process.env.POSTGRES_URL

if (!url) withoutDatabase('kysely postgres server needs POSTGRES_URL')
else
  for (const ids of ['string', 'serial'] as const) {
    const db = new Kysely({
      dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: url, max: 5 }) }),
    })
    runAdapterSuite({
      name: `kysely postgres server (${ids} ids)`,
      ids,
      make: async (setup) => {
        for (const table of [...suiteTables].reverse())
          await sql`drop table if exists ${sql.table(table.name)} cascade`.execute(db)
        await (await getMigrations(db, { type: 'postgres', tables: setup.tables, ids })).run()
        return kyselyAdapter(db, { type: 'postgres' })
      },
      close: () => db.destroy(),
    })
  }
