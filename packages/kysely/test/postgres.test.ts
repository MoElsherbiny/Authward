import { runAdapterSuite } from '@authward/test-utils'
import { PGlite } from '@electric-sql/pglite'
import { kyselyAdapter } from '../src/kysely-adapter'
import { getMigrations } from '../src/migrations'
import { pgliteKysely } from './pglite'

for (const ids of ['string', 'serial'] as const) {
  const pglite = new PGlite()
  runAdapterSuite({
    name: `kysely postgres (${ids} ids)`,
    ids,
    make: async (setup) => {
      const db = pgliteKysely<Record<string, never>>(pglite)
      await (await getMigrations(db, { type: 'postgres', tables: setup.tables, ids })).run()
      return kyselyAdapter(db, { type: 'postgres' })
    },
    close: () => pglite.close(),
  })
}
