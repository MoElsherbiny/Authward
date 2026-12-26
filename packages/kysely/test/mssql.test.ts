import { runAdapterSuite, suiteTables, withoutDatabase } from '@authward/test-utils'
import { Kysely, MssqlDialect, sql } from 'kysely'
import * as tarn from 'tarn'
import * as tedious from 'tedious'
import { kyselyAdapter } from '../src/kysely-adapter'
import { getMigrations } from '../src/migrations'

// Runs in CI against a SQL Server service. Set MSSQL_PASSWORD to run it locally.
const password = process.env.MSSQL_PASSWORD

function connect(secret: string): Kysely<Record<string, Record<string, unknown>>> {
  const config: tedious.ConnectionConfiguration = {
    server: process.env.MSSQL_HOST ?? 'localhost',
    authentication: { type: 'default', options: { userName: 'sa', password: secret } },
    options: { port: 1433, trustServerCertificate: true, encrypt: false },
  }
  return new Kysely({
    dialect: new MssqlDialect({
      tarn: { ...tarn, options: { min: 0, max: 5 } },
      tedious: { ...tedious, connectionFactory: () => new tedious.Connection(config) },
    }),
  })
}

if (!password) withoutDatabase('kysely mssql needs MSSQL_PASSWORD')
else
  for (const ids of ['string', 'serial'] as const) {
    const db = connect(password)
    runAdapterSuite({
      name: `kysely mssql (${ids} ids)`,
      ids,
      make: async (setup) => {
        for (const table of [...suiteTables].reverse())
          await sql`drop table if exists ${sql.table(table.name)}`.execute(db)
        await (await getMigrations(db, { type: 'mssql', tables: setup.tables, ids })).run()
        return kyselyAdapter(db, { type: 'mssql' })
      },
      close: () => db.destroy(),
    })
  }
