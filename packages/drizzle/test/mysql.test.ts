import { generateSchemaSQL } from '@authward/kysely'
import { runAdapterSuite, suiteTables, withoutDatabase } from '@authward/test-utils'
import { drizzle } from 'drizzle-orm/mysql2'
import { createPool } from 'mysql2/promise'
import { drizzleAdapter } from '../src/drizzle-adapter'

// Runs in CI against a MySQL service. Set MYSQL_URL to run it locally.
const url = process.env.MYSQL_URL

if (!url) withoutDatabase('drizzle mysql needs MYSQL_URL')
else
  for (const ids of ['string', 'serial'] as const) {
    const pool = createPool({ uri: url, timezone: 'Z' })
    runAdapterSuite({
      name: `drizzle mysql (${ids} ids)`,
      ids,
      make: async (setup) => {
        for (const table of [...suiteTables].reverse())
          await pool.query(`drop table if exists \`${table.name}\``)
        for (const statement of generateSchemaSQL({ type: 'mysql', tables: setup.tables, ids }))
          await pool.query(statement)
        return drizzleAdapter(drizzle(pool), { provider: 'mysql' })
      },
      close: () => pool.end(),
    })
  }
