import { generateSchemaSQL } from '@authward/kysely'
import { ITEM, item, suiteSetup } from '@authward/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { drizzleAdapter } from '../src/drizzle-adapter'
import type { DrizzleLike } from '../src/drizzle-driver'
import { nodeSqliteDrizzle } from './node-sqlite-proxy'
import { syncSqliteDrizzle } from './sync-sqlite'

function makeSqlite() {
  const { db, raw } = nodeSqliteDrizzle()
  const setup = suiteSetup('string')
  for (const statement of generateSchemaSQL({
    type: 'sqlite',
    tables: setup.tables,
    ids: 'string',
  }))
    raw.exec(statement)
  const adapter = drizzleAdapter(db, { provider: 'sqlite' })
  adapter.setup?.(setup)
  return { adapter, db, raw, setup }
}

describe('@authward/drizzle security & lifecycle hardening', () => {
  it('performs strictly case-sensitive and wildcard-safe text matching on SQLite', async () => {
    const { adapter } = makeSqlite()
    await adapter.create({ model: ITEM, data: item({ id: '1', label: 'Admin', note: 'Alpha' }) })
    await adapter.create({ model: ITEM, data: item({ id: '2', label: 'admin', note: 'alpha' }) })
    await adapter.create({ model: ITEM, data: item({ id: '3', label: '50%_off', note: null }) })
    await adapter.create({ model: ITEM, data: item({ id: '4', label: '5000off', note: '' }) })
    await adapter.create({ model: ITEM, data: item({ id: '5', label: 'fooBar', note: '🎉Alpha' }) })
    await adapter.create({ model: ITEM, data: item({ id: '6', label: 'foobar', note: '🎉alpha' }) })

    const containsCase = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'label', operator: 'contains', value: 'Admin' }],
    })
    const startsCase = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'label', operator: 'starts_with', value: 'Ad' }],
    })
    const endsCase = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'label', operator: 'ends_with', value: 'Bar' }],
    })
    const wildContains = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'label', operator: 'contains', value: '50%_' }],
    })
    const wildStarts = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'label', operator: 'starts_with', value: '50%_' }],
    })
    const wildEnds = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'label', operator: 'ends_with', value: '%_off' }],
    })
    const emojiStarts = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'note', operator: 'starts_with', value: '🎉A' }],
    })
    const emptyEnds = await adapter.findMany({
      model: ITEM,
      where: [{ field: 'note', operator: 'ends_with', value: '' }],
    })

    expect(containsCase.map((row) => row.id)).toEqual(['1'])
    expect(startsCase.map((row) => row.id)).toEqual(['1'])
    expect(endsCase.map((row) => row.id)).toEqual(['5'])
    expect(wildContains.map((row) => row.id)).toEqual(['3'])
    expect(wildStarts.map((row) => row.id)).toEqual(['3'])
    expect(wildEnds.map((row) => row.id)).toEqual(['3'])
    expect(emojiStarts.map((row) => row.id)).toEqual(['5'])
    expect(emptyEnds.map((row) => row.id).sort()).toEqual(['1', '2', '4', '5', '6'])
  })

  it('re-applies full where predicate atomically in delete()', async () => {
    const { adapter, raw } = makeSqlite()
    await adapter.create({ model: ITEM, data: item({ id: 'race-1', score: 1 }) })

    const origPrepare = raw.prepare.bind(raw)
    let mutateAfterSelect = true
    raw.prepare = ((sqlText: string) => {
      const stmt = origPrepare(sqlText)
      if (!mutateAfterSelect || !sqlText.toLowerCase().startsWith('select')) return stmt
      mutateAfterSelect = false
      const origAll = stmt.all.bind(stmt)
      stmt.all = ((...params: unknown[]) => {
        const rows = origAll(...(params as never[]))
        origPrepare("UPDATE suite_item SET score = 99 WHERE id = 'race-1'").run()
        return rows
      }) as typeof stmt.all
      return stmt
    }) as typeof raw.prepare

    await adapter.delete({
      model: ITEM,
      where: [
        { field: 'id', value: 'race-1' },
        { field: 'score', value: 1 },
      ],
    })

    const surviving = await adapter.findOne({
      model: ITEM,
      where: [{ field: 'id', value: 'race-1' }],
    })
    expect(surviving).not.toBeNull()
    expect(surviving?.score).toBe(99)
  })

  it('wires close() to $client.end() or $client.close() including callable clients and sync sqlite', async () => {
    const setup = suiteSetup('string')
    const poolEnd = vi.fn(async () => undefined)
    const fnClient = Object.assign(() => undefined, { end: vi.fn(async () => undefined) })
    const syncClose = vi.fn(() => undefined)

    const fakeDb = (client?: object): DrizzleLike => ({
      select: () => ({}) as never,
      insert: () => ({}) as never,
      update: () => ({}) as never,
      delete: () => ({}) as never,
      ...(client ? { $client: client } : {}),
    })

    const pgAdapter = drizzleAdapter(fakeDb({ end: poolEnd }), { provider: 'pg' })
    pgAdapter.setup?.(setup)
    await pgAdapter.close?.()
    expect(poolEnd).toHaveBeenCalledTimes(1)

    const postgresJsAdapter = drizzleAdapter(fakeDb(fnClient), { provider: 'pg' })
    postgresJsAdapter.setup?.(setup)
    await postgresJsAdapter.close?.()
    expect(fnClient.end).toHaveBeenCalledTimes(1)

    const { db: syncDb } = syncSqliteDrizzle()
    Object.assign(syncDb.$client, { close: syncClose })
    const sqliteAdapter = drizzleAdapter(syncDb, { provider: 'sqlite' })
    sqliteAdapter.setup?.(setup)
    await sqliteAdapter.close?.()
    expect(syncClose).toHaveBeenCalledTimes(1)

    const noClientAdapter = drizzleAdapter(fakeDb(), { provider: 'pg' })
    noClientAdapter.setup?.(setup)
    expect(noClientAdapter.close).toBeUndefined()
  })
})
