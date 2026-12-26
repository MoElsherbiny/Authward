import { runAdapterSuite } from '@authward/test-utils'
import { Kysely, SqliteDialect } from 'kysely'
import { kyselyAdapter } from '../src/kysely-adapter'
import { getMigrations } from '../src/migrations'
import { nodeSqlite } from './node-sqlite'

for (const ids of ['string', 'serial'] as const)
  runAdapterSuite({
    name: `kysely sqlite (${ids} ids)`,
    ids,
    make: async (setup) => {
      const db = new Kysely({ dialect: new SqliteDialect({ database: nodeSqlite() }) })
      await (await getMigrations(db, { type: 'sqlite', tables: setup.tables, ids })).run()
      return kyselyAdapter(db, { type: 'sqlite' })
    },
  })
