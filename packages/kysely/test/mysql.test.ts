import { runAdapterSuite, suiteTables, withoutDatabase } from '@authward/test-utils'
import { Kysely, MysqlDialect, sql } from 'kysely'
import { createPool } from 'mysql2'
import { kyselyAdapter } from '../src/kysely-adapter'
import { getMigrations } from '../src/migrations'

// Runs in CI against a MySQL service. Set MYSQL_URL to run it locally.
const url = process.env.MYSQL_URL

if (!url) withoutDatabase('kysely mysql needs MYSQL_URL')
else
  for (const ids of ['string', 'serial'] as const) {
    const db = new Kysely({
      dialect: new MysqlDialect({ pool: createPool({ uri: url, timezone: 'Z' }) }),
    })
    runAdapterSuite({
      name: `kysely mysql (${ids} ids)`,
      ids,
      make: async (setup) => {
        for (const table of [...suiteTables].reverse())
          await sql`drop table if exists ${sql.table(table.name)}`.execute(db)
        await (await getMigrations(db, { type: 'mysql', tables: setup.tables, ids })).run()
        return kyselyAdapter(db, { type: 'mysql' })
      },
      close: () => db.destroy(),
    })
  }
