import { type SchemaDescription, toTables } from '@authward/core'
import { PGlite } from '@electric-sql/pglite'
import { Kysely, SqliteDialect, sql } from 'kysely'
import { describe, expect, it } from 'vitest'
import { schemaSnapshot } from '../src/introspect'
import { kyselyAdapter } from '../src/kysely-adapter'
import { generateSchemaSQL, getMigrations } from '../src/migrations'
import { nodeSqlite } from './node-sqlite'
import { pgliteKysely } from './pglite'

const ref = (model: string) =>
  ({ type: 'string', references: { model, field: 'id', onDelete: 'cascade' } }) as const

const before: SchemaDescription = {
  person: { modelName: 'person', fields: { name: { type: 'string' } } },
}
const after: SchemaDescription = {
  person: {
    modelName: 'person',
    uniques: [['name', 'plan']],
    indexes: [['plan', 'phone']],
    fields: {
      name: { type: 'string' },
      phone: { type: 'string', required: false, unique: true },
      plan: { type: 'string', defaultValue: "it's free" },
      banned: { type: 'boolean', required: false, defaultValue: false },
      uses: { type: 'number', defaultValue: 3 },
    },
  },
}
const sqlite = () => new Kysely({ dialect: new SqliteDialect({ database: nodeSqlite() }) })
const postgres = () => pgliteKysely<unknown>(new PGlite())
const engines = [
  ['sqlite', sqlite],
  ['postgres', postgres],
] as const

describe.each(engines)('getMigrations on %s', (type, connect) => {
  const plan = (db: ReturnType<typeof connect>, schema: SchemaDescription) =>
    getMigrations(db, { type, tables: toTables(schema) })

  it('gives rows that exist the default of a new column', async () => {
    // Arrange
    const db = connect()
    await (await plan(db, before)).run()
    await sql`insert into person (id, name) values ('1', 'Ada')`.execute(db)

    // Act
    await (await plan(db, after)).run()

    // Assert
    const adapter = kyselyAdapter(db, { type })
    adapter.setup?.({ tables: toTables(after), ids: 'string' })
    expect(
      await adapter.findMany({ model: 'person', where: [{ field: 'banned', value: false }] }),
    ).toEqual([{ id: '1', name: 'Ada', phone: null, plan: "it's free", banned: false, uses: 3 }])
    expect((await plan(db, after)).compile()).toEqual([])
  })

  it('rolls a failed run back, and finishes it on the next one', async () => {
    // Arrange: two rows that clash on the new unique pair.
    const db = connect()
    await (await plan(db, before)).run()
    await sql`insert into person (id, name) values ('1', 'Ada'), ('2', 'Ada')`.execute(db)

    // Act
    const failed = await plan(db, after)
    await expect(failed.run()).rejects.toThrow()
    const untouched = await plan(db, after)
    await sql`delete from person where id = '2'`.execute(db)
    await untouched.run()

    // Assert
    expect(untouched.compile()).toEqual(failed.compile())
    expect((await plan(db, after)).compile()).toEqual([])
  })

  it('finds unique constraints and indexes that are missing by themselves', async () => {
    // Arrange
    const db = connect()
    await (await plan(db, after)).run()
    await sql`drop index person_name_plan_key`.execute(db)
    await sql`drop index person_plan_phone_idx`.execute(db)

    // Act
    const changes = await plan(db, after)
    await changes.run()

    // Assert
    expect([changes.toCreate, changes.toAdd]).toEqual([[], []])
    expect(changes.toIndex).toEqual([
      {
        table: 'person',
        keys: [
          { name: 'person_name_plan_key', columns: ['name', 'plan'], unique: true },
          { name: 'person_plan_phone_idx', columns: ['plan', 'phone'], unique: false },
        ],
      },
    ])
    expect((await plan(db, after)).compile()).toEqual([])
  })
})

describe('PostgreSQL schemas', () => {
  it('ignores a table with the same name in another schema, and a chosen one is used', async () => {
    // Arrange
    const db = postgres()
    const tables = toTables(after)
    await sql`create schema other`.execute(db)
    await sql`create schema auth`.execute(db)
    await sql`create table other.person (id text primary key)`.execute(db)

    // Act
    const own = await getMigrations(db, { type: 'postgres', tables })
    await own.run()
    const inAuth = await getMigrations(db, { type: 'postgres', tables, schema: 'auth' })
    await inAuth.run()

    // Assert
    expect(own.toCreate).toHaveLength(1)
    expect(inAuth.toCreate).toHaveLength(1)
    const adapter = kyselyAdapter(db, { type: 'postgres', schema: 'auth' })
    adapter.setup?.({ tables, ids: 'string' })
    await adapter.create({ model: 'person', data: { id: '1', name: 'Ada', plan: 'x', uses: 0 } })
    await adapter.transaction?.((tx) =>
      tx.update({ model: 'person', where: [{ field: 'id', value: '1' }], update: { name: 'Bo' } }),
    )
    const page = await adapter.findMany({
      model: 'person',
      sortBy: { field: 'name', direction: 'asc' },
      limit: 5,
    })
    expect(page).toHaveLength(1)
    const rows = await sql<{ name: string }>`select name from auth.person`.execute(db)
    expect(rows.rows).toEqual([{ name: 'Bo' }])
    expect(await sql`select 1 from public.person`.execute(db)).toMatchObject({ rows: [] })
    const again = await getMigrations(db, { type: 'postgres', tables, schema: 'auth' })
    expect(again.compile()).toEqual([])
  })
})

describe('generateSchemaSQL', () => {
  it('writes only what changed since a snapshot', () => {
    // Arrange
    const existing = JSON.parse(JSON.stringify(schemaSnapshot(toTables(before))))

    // Act
    const statements = generateSchemaSQL({ type: 'sqlite', tables: toTables(after), existing })
    const nothing = generateSchemaSQL({
      type: 'sqlite',
      tables: toTables(after),
      existing: schemaSnapshot(toTables(after)),
    })

    // Assert
    expect(statements.join('\n')).not.toContain('create table')
    expect(statements).toContain(
      `alter table "person" add column "plan" text default 'it''s free' not null;`,
    )
    expect(statements).toContain(
      'create unique index "person_name_plan_key" on "person" ("name", "plan");',
    )
    expect(nothing).toEqual([])
  })

  it('suits SQL Server: one cascade path, and uniques that skip empty values', () => {
    // Arrange
    const tables = toTables({
      ...after,
      org: { modelName: 'org', fields: { name: { type: 'string' } } },
      team: { modelName: 'team', fields: { orgId: ref('org') } },
      seat: {
        modelName: 'seat',
        fields: { teamId: ref('team'), orgId: ref('org'), personId: ref('person') },
      },
    })

    // Act
    const text = generateSchemaSQL({ type: 'mssql', tables }).join('\n')

    // Assert
    const seat = text.slice(text.indexOf('create table "seat"')).split('\n')[0]
    expect(seat).toContain('references "team" ("id") on delete cascade')
    expect(seat).toContain('references "org" ("id") on delete no action')
    expect(seat).toContain('references "person" ("id") on delete cascade')
    expect(text).toContain(
      'create unique index "person_phone_key" on "person" ("phone") where "phone" is not null;',
    )
    expect(text).toContain(`default N'it''s free'`)
  })

  it('suits MySQL: real foreign keys, and defaults it accepts on text', () => {
    // Arrange
    const tables = toTables({
      org: { modelName: 'org', fields: { tier: { type: 'string', defaultValue: 'a\\b' } } },
      team: { modelName: 'team', fields: { orgId: ref('org') } },
    })

    // Act
    const [org, team] = generateSchemaSQL({ type: 'mysql', tables })

    // Assert
    expect(org).toContain("`tier` text collate utf8mb4_bin default ('a\\\\b') not null")
    expect(team).toContain(
      'constraint `team_orgId_fkey` foreign key (`orgId`) references `org` (`id`) on delete cascade',
    )
  })
})

describe('kyselyAdapter', () => {
  it('says what is wrong when the database type is missing', () => {
    expect(() => kyselyAdapter(sqlite(), {} as never)).toThrow(/Invalid option "type"/)
  })
})
