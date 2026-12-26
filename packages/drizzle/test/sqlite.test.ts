import { generateSchemaSQL } from '@authward/kysely'
import { runAdapterSuite } from '@authward/test-utils'
import { drizzleAdapter } from '../src/drizzle-adapter'
import { nodeSqliteDrizzle } from './node-sqlite-proxy'

for (const ids of ['string', 'serial'] as const)
  runAdapterSuite({
    name: `drizzle sqlite (${ids} ids)`,
    ids,
    make: (setup) => {
      const { db, raw } = nodeSqliteDrizzle()
      for (const statement of generateSchemaSQL({ type: 'sqlite', tables: setup.tables, ids }))
        raw.exec(statement)
      return drizzleAdapter(db, { provider: 'sqlite' })
    },
  })
