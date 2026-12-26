import { ITEM, item, suiteSetup } from '@authward/test-utils'
import { Kysely, SqliteDialect } from 'kysely'
import { describe, expect, it, vi } from 'vitest'
import { kyselyAdapter } from '../src/kysely-adapter'
import { getMigrations } from '../src/migrations'
import { nodeSqlite } from './node-sqlite'

async function makeSqlite(transactions = true) {
  const raw = nodeSqlite()
  const db = new Kysely({ dialect: new SqliteDialect({ database: raw }) })
  const setup = suiteSetup('string')
  await (await getMigrations(db, { type: 'sqlite', tables: setup.tables, ids: 'string' })).run()
  const adapter = kyselyAdapter(db, { type: 'sqlite', transactions })
  adapter.setup?.(setup)
  return { adapter, db, raw, setup }
}

describe('@authward/kysely security & lifecycle hardening', () => {
  it('performs strictly case-sensitive and wildcard-safe text matching on SQLite', async () => {
    const { adapter } = await makeSqlite()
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
    const { adapter, raw } = await makeSqlite()
    await adapter.create({ model: ITEM, data: item({ id: 'race-1', score: 1 }) })

    const origPrepare = raw.prepare.bind(raw)
    let mutateAfterSelect = true
    raw.prepare = ((sqlText: string) => {
      const stmt = origPrepare(sqlText)
      if (!mutateAfterSelect || !sqlText.toLowerCase().startsWith('select')) return stmt
      mutateAfterSelect = false
      const origAll = stmt.all.bind(stmt)
      stmt.all = (values) => {
        const rows = origAll(values)
        origPrepare("UPDATE suite_item SET score = 99 WHERE id = 'race-1'").run([])
        return rows
      }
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

  it('wires close() to db.destroy() with and without transactions, and omits close() on tx', async () => {
    const { adapter, db } = await makeSqlite(true)
    const destroySpy = vi.spyOn(db, 'destroy')

    let txHasClose = true
    await adapter.transaction?.(async (tx) => {
      txHasClose = tx.close !== undefined
    })
    await adapter.close?.()

    expect(txHasClose).toBe(false)
    expect(destroySpy).toHaveBeenCalledTimes(1)

    const { adapter: noTxAdapter, db: noTxDb } = await makeSqlite(false)
    const noTxDestroy = vi.spyOn(noTxDb, 'destroy')
    await noTxAdapter.close?.()
    expect(noTxDestroy).toHaveBeenCalledTimes(1)
  })
})
