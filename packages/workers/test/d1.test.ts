import { createAuth } from '@authward/core'
import { getMigrations } from '@authward/kysely'
import { runAdapterSuite } from '@authward/test-utils'
import { Kysely } from 'kysely'
import { describe, expect, it } from 'vitest'
import { d1Adapter } from '../src/d1-adapter'
import { D1Dialect } from '../src/d1-dialect'
import { fakeD1 } from './fakes'

for (const ids of ['string', 'serial'] as const)
  runAdapterSuite({
    name: `d1 (${ids} ids)`,
    ids,
    transactions: false,
    make: async (setup) => {
      const adapter = d1Adapter(fakeD1())
      await (
        await getMigrations(adapter.kysely, { type: 'sqlite', tables: setup.tables, ids })
      ).run()
      return adapter
    },
  })

describe('d1Adapter', () => {
  it('omits adapter.transaction and runs store.transaction step by step without BEGIN', async () => {
    // Arrange
    const d1 = fakeD1()
    const adapter = d1Adapter(d1)
    const auth = createAuth({
      secret: crypto.randomUUID() + crypto.randomUUID(),
      database: adapter,
    })
    const { store } = await auth.$context

    // Act
    const value = await store.transaction(async () => 'done')

    // Assert
    expect(adapter.transaction).toBeUndefined()
    expect(value).toBe('done')
    expect(adapter.type).toBe('sqlite')
    expect(d1.sql.some((sql) => /^\s*begin/i.test(sql))).toBe(false)
  })

  it('sends every value as a bound parameter', async () => {
    // Arrange
    const d1 = fakeD1()
    const db = new Kysely<{ t: { name: string } }>({ dialect: new D1Dialect(d1) })
    await db.schema.createTable('t').addColumn('name', 'text').execute()

    // Act
    await db.insertInto('t').values({ name: "x'); DROP TABLE t; --" }).execute()
    const rows = await db.selectFrom('t').selectAll().execute()

    // Assert
    expect(rows).toEqual([{ name: "x'); DROP TABLE t; --" }])
    expect(d1.sql.some((sql) => sql.includes('DROP'))).toBe(false)
  })

  it('says plainly that D1 has no transactions or streaming', async () => {
    // Arrange
    const db = new Kysely<{ t: { name: string } }>({ dialect: new D1Dialect(fakeD1()) })

    // Act
    const transaction = db.transaction().execute(async () => 1)
    const stream = async () => {
      for await (const _row of db.selectFrom('t').selectAll().stream()) return
    }

    // Assert
    await expect(transaction).rejects.toThrow(/no interactive transactions/)
    await expect(stream()).rejects.toThrow(/does not stream/)
  })
})
