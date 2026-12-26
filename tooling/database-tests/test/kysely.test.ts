import { DatabaseSync } from 'node:sqlite'
import { getMigrations, type KyselyDatabaseType, kyselyAdapter } from '@authward/kysely'
import { memoryAdapter } from '@authward/memory'
import { withoutDatabase } from '@authward/test-utils'
import { PGlite } from '@electric-sql/pglite'
import { Kysely, MysqlDialect, PGliteDialect, PostgresDialect, SqliteDialect, sql } from 'kysely'
import { createPool } from 'mysql2'
import pg from 'pg'
import { type Engine, pluginTableCases } from './cases'
import { connectMssql } from './mssql'
import { tables } from './setup'

type Database = Kysely<Record<string, Record<string, unknown>>>

/** Migrates, checks that nothing is left to do, and returns the adapter. */
async function migrated(db: Database, type: KyselyDatabaseType, schema?: string): Promise<Engine> {
  const options = { type, tables, ...(schema ? { schema } : {}) }
  await (await getMigrations(db, options)).run()
  const left = (await getMigrations(db, options)).compile()
  if (left.length > 0) throw new Error(`Still to migrate: ${left.join('\n')}`)
  return {
    adapter: kyselyAdapter(db, { type, ...(schema ? { schema } : {}) }),
    close: () => db.destroy(),
  }
}

const name = `authward_plugins_${Date.now()}`

pluginTableCases('memory', async () => ({ adapter: memoryAdapter() }))

pluginTableCases('kysely on SQLite', async () => {
  const raw = new DatabaseSync(':memory:')
  raw.exec('PRAGMA foreign_keys = ON')
  const database = {
    close: () => raw.close(),
    prepare(source: string) {
      const statement = raw.prepare(source)
      return {
        reader: statement.columns().length > 0,
        all: (values: readonly unknown[]) => statement.all(...(values as never[])),
        run: (values: readonly unknown[]) => statement.run(...(values as never[])),
        iterate: (values: readonly unknown[]) => statement.iterate(...(values as never[])),
      }
    },
  }
  return migrated(new Kysely({ dialect: new SqliteDialect({ database }) }), 'sqlite')
})

pluginTableCases('kysely on PGlite', () =>
  migrated(new Kysely({ dialect: new PGliteDialect({ pglite: new PGlite() }) }), 'postgres'),
)

const { POSTGRES_URL, MYSQL_URL, MSSQL_PASSWORD } = process.env

if (!POSTGRES_URL) withoutDatabase('PostgreSQL needs POSTGRES_URL')
else
  pluginTableCases('kysely on PostgreSQL', async () => {
    const pool = new pg.Pool({ connectionString: POSTGRES_URL, max: 5 })
    const db: Database = new Kysely({ dialect: new PostgresDialect({ pool }) })
    await sql`create schema ${sql.id(name)}`.execute(db)
    const { adapter } = await migrated(db, 'postgres', name)
    const close = async () => {
      await sql`drop schema ${sql.id(name)} cascade`.execute(db)
      await db.destroy()
    }
    return { adapter, close }
  })

if (!MYSQL_URL) withoutDatabase('MySQL needs MYSQL_URL')
else
  pluginTableCases('kysely on MySQL', async () => {
    const server: Database = new Kysely({
      dialect: new MysqlDialect({ pool: createPool(MYSQL_URL) }),
    })
    await sql`create database ${sql.id(name)}`.execute(server)
    const url = new URL(MYSQL_URL)
    url.pathname = `/${name}`
    const { adapter, close } = await migrated(
      new Kysely({ dialect: new MysqlDialect({ pool: createPool(url.href) }) }),
      'mysql',
    )
    return {
      adapter,
      close: async () => {
        await close?.()
        await sql`drop database ${sql.id(name)}`.execute(server)
        await server.destroy()
      },
    }
  })

if (!MSSQL_PASSWORD) withoutDatabase('SQL Server needs MSSQL_PASSWORD')
else
  pluginTableCases('kysely on SQL Server', async () => {
    const server = connectMssql(MSSQL_PASSWORD, 'master')
    await sql`create database ${sql.id(name)}`.execute(server)
    const { adapter, close } = await migrated(connectMssql(MSSQL_PASSWORD, name), 'mssql')
    return {
      adapter,
      close: async () => {
        await close?.()
        await sql`drop database ${sql.id(name)}`.execute(server)
        await server.destroy()
      },
    }
  })
