import { generateSchemaSQL } from '@authward/kysely'
import { runAdapterSuite } from '@authward/test-utils'
import { PGlite } from '@electric-sql/pglite'
import { drizzle } from 'drizzle-orm/pglite'
import { drizzleAdapter } from '../src/drizzle-adapter'

for (const ids of ['string', 'serial'] as const) {
  const pglite = new PGlite()
  runAdapterSuite({
    name: `drizzle postgres (${ids} ids)`,
    ids,
    make: async (setup) => {
      for (const statement of generateSchemaSQL({ type: 'postgres', tables: setup.tables, ids }))
        await pglite.exec(statement)
      return drizzleAdapter(drizzle(pglite), { provider: 'pg' })
    },
    close: () => pglite.close(),
  })
}
