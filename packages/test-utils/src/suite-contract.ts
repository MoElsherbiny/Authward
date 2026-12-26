import type { Row } from '@authward/core'
import { expect, it } from 'vitest'
import type { SuiteContext } from './adapter-suite'
import { ITEM, item } from './suite-schema'

/** Unique pairs, atomic counts, exact text and stable pages. */
export function contractCases({ adapter }: SuiteContext): void {
  const add = (overrides: Row): Promise<Row> =>
    adapter().create({ model: ITEM, data: item(overrides) })

  it('keeps pairs of columns unique together', async () => {
    // Arrange
    await add({ realm: 'a', slot: 1 })
    const moved = await add({ realm: 'b', slot: 1 })
    await add({ realm: 'a', slot: 2 })

    // Act
    const same = add({ realm: 'a', slot: 1 })
    await expect(same).rejects.toMatchObject({ name: 'AuthwardError', code: 'CONFLICT' })
    const update = adapter().update({
      model: ITEM,
      where: [{ field: 'id', value: moved.id }],
      update: { realm: 'a' },
    })

    // Assert
    await expect(update).rejects.toMatchObject({ name: 'AuthwardError', code: 'CONFLICT' })
    expect(await adapter().count({ model: ITEM })).toBe(3)
  })

  it('lets any number of rows leave part of a unique pair empty', async () => {
    await add({ realm: 'a', slot: null })
    await add({ realm: 'a', slot: null })
    await add({ realm: null, slot: null })
    await add({ realm: null, slot: null })

    expect(await adapter().count({ model: ITEM })).toBe(4)
  })

  it('lets only one of many parallel rows take a unique pair', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () => add({ realm: 'race', slot: 1 })),
    )

    expect(results.filter((entry) => entry.status === 'fulfilled')).toHaveLength(1)
    for (const entry of results)
      if (entry.status === 'rejected')
        expect(entry.reason).toMatchObject({ name: 'AuthwardError', code: 'CONFLICT' })
  })

  it('counts atomically, so parallel calls lose nothing', async ({ skip }) => {
    if (!adapter().increment) return skip('this adapter has no atomic increment')
    const { id } = await add({ hits: 5 })
    const where = [{ field: 'id', value: id }]

    const changed = await Promise.all(
      Array.from({ length: 10 }, () =>
        adapter().increment?.({ model: ITEM, where, field: 'hits', amount: 1 }),
      ),
    )

    expect(changed).toEqual(Array.from({ length: 10 }, () => 1))
    expect(await adapter().findOne({ model: ITEM, where })).toMatchObject({ hits: 15 })
  })

  it('counts from an empty column, sets others with it, and says how many rows matched', async ({
    skip,
  }) => {
    if (!adapter().increment) return skip('this adapter has no atomic increment')
    await add({ code: 'low', score: 1, tries: null })
    await add({ code: 'high', score: 9, tries: 2 })
    const at = new Date(Date.UTC(2031, 0, 1))
    const count = (score: number) =>
      adapter().increment?.({
        model: ITEM,
        where: [{ field: 'score', value: score, operator: 'lte' }],
        field: 'tries',
        amount: -1,
        update: { note: '$label', happened_at: at },
      })

    const changed = [await count(9), await count(0)]

    expect(changed).toEqual([2, 0])
    const rows = await adapter().findMany({
      model: ITEM,
      sortBy: { field: 'score', direction: 'asc' },
    })
    expect(rows.map((row) => row.tries)).toEqual([-1, 1])
    for (const row of rows) expect(row).toMatchObject({ note: '$label', happened_at: at })
  })

  it('compares text exactly, with letter case and accents', async () => {
    // Arrange
    const spellings = ['resume@example.com', 'Resume@example.com', 'résumé@example.com']
    for (const text of spellings) await add({ label: text, code: text })

    // Act & Assert
    for (const text of spellings)
      for (const field of ['label', 'code']) {
        const equal = await adapter().findMany({ model: ITEM, where: [{ field, value: text }] })
        const listed = await adapter().findMany({
          model: ITEM,
          where: [{ field, value: [text], operator: 'in' }],
        })
        expect([equal, listed].map((rows) => rows.map((row) => row.code))).toEqual([[text], [text]])
      }
  })

  it.each(['billing_admin', '100%', 'a[b]c', 'back\\slash', "it's!"])(
    'searches for %s as plain text',
    async (text) => {
      // Arrange
      await add({ label: `<${text}>`, note: 'hit' })
      await add({ label: `<${text.replace(/[^a-z0-9]/, 'x')}>`, note: 'miss' })
      const search = [{ field: 'label', value: text, operator: 'contains' as const }]

      // Act
      const found = await adapter().findMany({ model: ITEM, where: search })
      const either = await adapter().count({
        model: ITEM,
        where: [...search, { field: 'note', value: 'miss', connector: 'OR' }],
      })
      const removed = await adapter().deleteMany({ model: ITEM, where: search })

      // Assert
      expect(found.map((row) => row.note)).toEqual(['hit'])
      expect([either, removed]).toEqual([2, 1])
    },
  )

  it('stores long text in columns that have no index', async () => {
    const note = 'token.'.repeat(1000)

    const created = await add({ note, label: note })

    expect(created).toMatchObject({ note, label: note })
  })

  it('orders rows that tie by id, so pages never overlap', async () => {
    // Arrange
    for (let index = 0; index < 9; index++) await add({ score: 1 })
    const pages = async (sorted: boolean): Promise<unknown[]> => {
      const ids: unknown[] = []
      for (let offset = 0; offset < 9; offset += 3) {
        const rows = await adapter().findMany({
          model: ITEM,
          limit: 3,
          offset,
          ...(sorted ? { sortBy: { field: 'score', direction: 'desc' as const } } : {}),
        })
        ids.push(...rows.map((row) => row.id))
      }
      return ids
    }
    const byId = await adapter().findMany({
      model: ITEM,
      sortBy: { field: 'id', direction: 'asc' },
    })
    const expected = byId.map((row) => row.id)

    // Act & Assert
    expect(await pages(true)).toEqual(expected)
    expect(await pages(false)).toEqual(expected)
  })
}
