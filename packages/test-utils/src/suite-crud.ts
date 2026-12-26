import { createAuth } from '@authward/core'
import { expect, it } from 'vitest'
import type { SuiteContext } from './adapter-suite'
import { ITEM, item, suiteItemSchema } from './suite-schema'

/** Create, read, update, delete and count. */
export function crudCases({ adapter, ids }: SuiteContext): void {
  it('creates a row and reads every type back', async () => {
    // Arrange
    const data = item({ data: { tags: ['a', 'b'], nested: { n: 1 } }, note: 'hello' })

    // Act
    const created = await adapter().create({ model: ITEM, data })
    const found = await adapter().findOne({
      model: ITEM,
      where: [{ field: 'id', value: created.id }],
    })

    // Assert
    expect(typeof created.id).toBe('string')
    for (const row of [created, found]) {
      expect(row).toMatchObject({
        label: data.label,
        score: data.score,
        active: true,
        note: 'hello',
      })
      expect(row?.happened_at).toEqual(data.happened_at)
      expect(row?.data).toEqual({ tags: ['a', 'b'], nested: { n: 1 } })
    }
  })

  it('keeps null in optional columns', async () => {
    const created = await adapter().create({ model: ITEM, data: item({ active: false }) })

    expect(created).toMatchObject({ note: null, data: null, active: false })
  })

  if (ids === 'string')
    it('keeps the id it was given', async () => {
      const created = await adapter().create({ model: ITEM, data: { ...item(), id: 'given-id' } })

      expect(created.id).toBe('given-id')
    })
  else
    it('returns database ids as strings that find the row again', async () => {
      const created = await adapter().create({ model: ITEM, data: item() })
      const found = await adapter().findOne({
        model: ITEM,
        where: [{ field: 'id', value: created.id }],
      })

      expect(created.id).toMatch(/^\d+$/)
      expect(found?.id).toBe(created.id)
    })

  it('stores references to other tables', async () => {
    // Arrange
    const now = new Date()
    const user = await adapter().create({
      model: 'user',
      data: {
        ...(ids === 'string' ? { id: 'owner-1' } : {}),
        name: 'Ada',
        email: 'ada@x.io',
        emailVerified: false,
        createdAt: now,
        updatedAt: now,
      },
    })

    // Act
    const created = await adapter().create({ model: ITEM, data: item({ owner_id: user.id }) })

    // Assert
    expect(created.owner_id).toBe(user.id)
    expect(
      await adapter().count({ model: ITEM, where: [{ field: 'owner_id', value: user.id }] }),
    ).toBe(1)
  })

  it('returns null when nothing matches', async () => {
    const missing = ids === 'string' ? 'missing' : '999999'

    const found = await adapter().findOne({ model: ITEM, where: [{ field: 'id', value: missing }] })
    const updated = await adapter().update({
      model: ITEM,
      where: [{ field: 'id', value: missing }],
      update: { score: 1 },
    })

    expect(found).toBeNull()
    expect(updated).toBeNull()
  })

  it('updates one row and returns it', async () => {
    // Arrange
    const created = await adapter().create({ model: ITEM, data: item() })
    const at = new Date(Date.UTC(2030, 5, 1))

    // Act
    const updated = await adapter().update({
      model: ITEM,
      where: [{ field: 'id', value: created.id }],
      update: { label: 'changed', active: false, happened_at: at, data: { v: 2 } },
    })

    // Assert
    expect(updated).toMatchObject({
      id: created.id,
      label: 'changed',
      active: false,
      data: { v: 2 },
    })
    expect(updated?.happened_at).toEqual(at)
    expect(updated?.code).toBe(created.code)
  })

  it('updates, deletes and counts many rows', async () => {
    // Arrange
    for (const score of [1, 2, 3, 4]) await adapter().create({ model: ITEM, data: item({ score }) })
    const big = [{ field: 'score', value: 2, operator: 'gt' as const }]

    // Act
    const changed = await adapter().updateMany({ model: ITEM, where: big, update: { note: 'big' } })
    const noted = await adapter().count({ model: ITEM, where: [{ field: 'note', value: 'big' }] })
    const removed = await adapter().deleteMany({ model: ITEM, where: big })

    // Assert
    expect(changed).toBe(2)
    expect(noted).toBe(2)
    expect(removed).toBe(2)
    expect(await adapter().count({ model: ITEM })).toBe(2)
  })

  it('deletes one row', async () => {
    const created = await adapter().create({ model: ITEM, data: item() })

    await adapter().delete({ model: ITEM, where: [{ field: 'id', value: created.id }] })

    expect(await adapter().count({ model: ITEM })).toBe(0)
  })

  it('reports a unique clash as CONFLICT', async () => {
    await adapter().create({ model: ITEM, data: item({ code: 'same' }) })

    const second = adapter().create({ model: ITEM, data: item({ code: 'same' }) })

    await expect(second).rejects.toMatchObject({ name: 'AuthwardError', code: 'CONFLICT' })
  })

  it('allows only one winner in a concurrent conditional update', async () => {
    const created = await adapter().create({ model: ITEM, data: item({ score: 1 }) })

    const results = await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        adapter().update({
          model: ITEM,
          where: [
            { field: 'id', value: created.id },
            { field: 'score', value: 1 },
          ],
          update: { score: 2, note: `winner-${index}` },
        }),
      ),
    )

    const winners = results.filter((row) => row !== null)
    expect(winners).toHaveLength(1)
    expect(winners[0]?.score).toBe(2)
    expect(results.filter((row) => row === null)).toHaveLength(4)
  })

  it('resets optional columns back to null on update', async () => {
    const created = await adapter().create({
      model: ITEM,
      data: item({ note: 'initial', data: { k: 1 } }),
    })

    const updated = await adapter().update({
      model: ITEM,
      where: [{ field: 'id', value: created.id }],
      update: { note: null, data: null },
    })

    expect(updated?.note).toBeNull()
    expect(updated?.data).toBeNull()
  })

  it('resolves concurrent unique creates with one winner and CONFLICT for the rest', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 4 }, () =>
        adapter().create({ model: ITEM, data: item({ code: 'race-unique' }) }),
      ),
    )

    const fulfilled = results.filter((entry) => entry.status === 'fulfilled')
    const rejected = results.filter((entry) => entry.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(3)
    for (const failure of rejected)
      expect(failure.reason).toMatchObject({ name: 'AuthwardError', code: 'CONFLICT' })
  })

  it('supports DataStore create and update on timestamp-less models', async () => {
    const existing = adapter()
    const auth = createAuth({
      secret: crypto.randomUUID() + crypto.randomUUID(),
      database: { ...existing, setup: () => {} },
      ...(ids === 'serial' ? { advanced: { generateId: 'serial' } } : {}),
      plugins: [{ id: 'adapter-suite', schema: suiteItemSchema }],
    })
    const { store } = await auth.$context

    const created = await store.create<{ id: string; label: string; score: number }>('item', {
      label: 'ts-less',
      code: 'ts-less-1',
      score: 1,
      active: true,
      happenedAt: new Date(Date.UTC(2026, 0, 1)),
    })
    expect(created).not.toBeNull()
    if (!created) return
    const updated = await store.update<{ id: string; label: string; score: number }>(
      'item',
      [{ field: 'id', value: created.id }],
      { label: 'ts-less-updated' },
    )
    const count = await store.updateMany('item', [{ field: 'id', value: created.id }], {
      score: 2,
    })

    expect(updated?.label).toBe('ts-less-updated')
    expect(count).toBe(1)
  })
}
