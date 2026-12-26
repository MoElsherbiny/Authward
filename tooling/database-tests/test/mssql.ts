import { Kysely, MssqlDialect } from 'kysely'
import * as tarn from 'tarn'
import * as tedious from 'tedious'

/** Connects to the SQL Server from the environment, as CI starts it. */
export function connectMssql(
  password: string,
  database: string,
): Kysely<Record<string, Record<string, unknown>>> {
  const config: tedious.ConnectionConfiguration = {
    server: process.env.MSSQL_HOST ?? 'localhost',
    authentication: { type: 'default', options: { userName: 'sa', password } },
    options: {
      port: Number(process.env.MSSQL_PORT ?? 1433),
      database,
      trustServerCertificate: true,
      encrypt: false,
    },
  }
  return new Kysely({
    dialect: new MssqlDialect({
      tarn: { ...tarn, options: { min: 0, max: 5 } },
      tedious: { ...tedious, connectionFactory: () => new tedious.Connection(config) },
    }),
  })
}
