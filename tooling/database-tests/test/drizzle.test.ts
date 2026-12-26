import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { type DrizzleProvider, generateDrizzleSchema } from '@authward/cli'
import { drizzleAdapter } from '@authward/drizzle'
import { withoutDatabase } from '@authward/test-utils'
import { PGlite } from '@electric-sql/pglite'
import {
  generateDrizzleJson,
  generateMigration,
  generateMySQLDrizzleJson,
  generateMySQLMigration,
  generateSQLiteDrizzleJson,
  generateSQLiteMigration,
} from 'drizzle-kit/api'
import { drizzle as mysqlDrizzle } from 'drizzle-orm/mysql2'
import { drizzle as pgliteDrizzle } from 'drizzle-orm/pglite'
import { drizzle as proxyDrizzle } from 'drizzle-orm/sqlite-proxy'
import { createPool } from 'mysql2/promise'
import { expect, it } from 'vitest'
import { pluginTableCases } from './cases'
import { tables } from './setup'

/** The schema file the CLI writes, loaded as an app would load it. */
async function writtenSchema(provider: DrizzleProvider): Promise<Record<string, unknown>> {
  const dir = join(import.meta.dirname, 'generated')
  mkdirSync(dir, { recursive: true })
  const path = join(dir, `${provider}.ts`)
  writeFileSync(path, generateDrizzleSchema(tables, { provider }))
  return (await import(path)) as Record<string, unknown>
}

/** The SQL drizzle-kit makes from that file. */
async function migrationOf(provider: DrizzleProvider, schema: Record<string, unknown>) {
  if (provider === 'pg')
    return generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))
  if (provider === 'mysql')
    return generateMySQLMigration(
      await generateMySQLDrizzleJson({}),
      await generateMySQLDrizzleJson(schema),
    )
  return generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson(schema),
  )
}

pluginTableCases('drizzle on SQLite, with the generated schema', async () => {
  const raw = new DatabaseSync(':memory:')
  raw.exec('PRAGMA foreign_keys = ON')
  const schema = await writtenSchema('sqlite')
  for (const statement of await migrationOf('sqlite', schema)) raw.exec(statement)
  const db = proxyDrizzle(async (query, params, method) => {
    const rows = raw
      .prepare(query)
      .all(...(params as never[]))
      .map((row) => Object.values(row))
    return { rows: method === 'get' ? (rows[0] ?? []) : rows }
  })
  return { adapter: drizzleAdapter(db, { provider: 'sqlite', schema }) }
})

pluginTableCases('drizzle on PGlite, with the generated schema', async () => {
  const pglite = new PGlite()
  const schema = await writtenSchema('pg')
  for (const statement of await migrationOf('pg', schema)) await pglite.exec(statement)
  const adapter = drizzleAdapter(pgliteDrizzle(pglite), { provider: 'pg', schema })
  return { adapter, close: () => pglite.close() }
})

it('writes a MySQL schema with keys MySQL can index', async () => {
  const sql = (await migrationOf('mysql', await writtenSchema('mysql'))).join('\n')

  expect(sql).toContain('`relationship_')
  expect(sql).toMatch(/`objectId` varchar\(128\)/)
  expect(sql).toMatch(/`status` text .*DEFAULT \('pending'\)/)
})

const url = process.env.MYSQL_URL

if (!url) withoutDatabase('MySQL needs MYSQL_URL')
else
  pluginTableCases('drizzle on MySQL, with the generated schema', async () => {
    const name = `authward_drizzle_${Date.now()}`
    const server = createPool(url)
    await server.query(`create database \`${name}\``)
    const own = new URL(url)
    own.pathname = `/${name}`
    const pool = createPool(own.href)
    const schema = await writtenSchema('mysql')
    for (const statement of await migrationOf('mysql', schema)) await pool.query(statement)
    return {
      adapter: drizzleAdapter(mysqlDrizzle(pool), { provider: 'mysql', schema }),
      close: async () => {
        await pool.end()
        await server.query(`drop database \`${name}\``)
        await server.end()
      },
    }
  })
