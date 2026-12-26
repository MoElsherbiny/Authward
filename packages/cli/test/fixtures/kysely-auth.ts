import { createAuth } from '@authward/core'
import { kyselyAdapter } from '@authward/kysely'
import { PGlite } from '@electric-sql/pglite'
import { Kysely, PGliteDialect } from 'kysely'

// The test names a fresh data folder for each run.
const pglite = new PGlite(process.env.AUTHWARD_CLI_TEST_DB)

export const auth = createAuth({
  secret: 'kq3Vb8Lr2Xz9Pw4Nt7Hc1Jm6Yd5Fs0GaQ',
  database: kyselyAdapter(new Kysely({ dialect: new PGliteDialect({ pglite }) }), {
    type: 'postgres',
  }),
})
