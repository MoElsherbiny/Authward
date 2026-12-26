import { type AdapterSetup, AuthwardError, type Row } from '@authward/core'
import { describe, expect, it, vi } from 'vitest'
import { exactWhereChunks, sortAndSlice } from './exact-text'
import { prismaAdapter } from './prisma-adapter'

const SETUP: AdapterSetup = {
  ids: 'string',
  tables: [
    {
      name: 'item',
      model: 'item',
      columns: [
        {
          name: 'id',
          field: 'id',
          type: 'string',
          primaryKey: true,
          isId: true,
          required: true,
          unique: true,
          index: false,
        },
        {
          name: 'label',
          field: 'label',
          type: 'string',
          primaryKey: false,
          isId: false,
          required: true,
          unique: false,
          index: false,
        },
        {
          name: 'tag',
          field: 'tag',
          type: 'string',
          primaryKey: false,
          isId: false,
          required: false,
          unique: false,
          index: false,
        },
        {
          name: 'score',
          field: 'score',
          type: 'number',
          primaryKey: false,
          isId: false,
          required: false,
          unique: false,
          index: false,
        },
      ],
    },
  ],
}

const table = SETUP.tables[0]
if (!table) throw new Error('Missing item table')

function makeDelegate(rows: Row[]) {
  return {
    create: vi.fn(async ({ data }: { data: Row }) => data),
    findFirst: vi.fn(async ({ where }: { where?: Record<string, unknown> }) => {
      const idClause = where?.id as { in?: unknown[] } | undefined
      if (idClause?.in) return rows.find((r) => idClause.in?.includes(r.id)) ?? null
      return rows[0] ?? null
    }),
    findMany: vi.fn(
      async (args: { where?: Record<string, unknown>; skip?: number; take?: number }) => {
        const idClause = args.where?.id as { in?: unknown[] } | undefined
        const source = idClause?.in ? rows.filter((r) => idClause.in?.includes(r.id)) : rows
        const start = args.skip ?? 0
        const end = args.take === undefined ? source.length : start + args.take
        return source.slice(start, end)
      },
    ),
    updateMany: vi.fn(async () => ({ count: 0 })),
    delete: vi.fn(async () => ({})),
    deleteMany: vi.fn(async () => ({ count: 0 })),
    count: vi.fn(async () => rows.length),
  }
}

describe('exactWhereChunks and sortAndSlice edge cases', () => {
  it('handles non-text queries, AND intersections, empty matches, and OR limits', async () => {
    const rows: Row[] = [
      { id: '1', label: 'alpha_50%', tag: 'pre_a' },
      { id: '2', label: 'alpha_50%', tag: 'pre_b' },
      { id: '3', label: 'beta', tag: 'pre_a' },
    ]
    const delegate = makeDelegate(rows)

    const plain = await exactWhereChunks(table, [{ field: 'id', value: '1' }], () => delegate)
    expect(plain).toEqual([{ id: '1' }])

    const intersected = await exactWhereChunks(
      table,
      [
        { field: 'label', operator: 'contains', value: '50%' },
        { field: 'tag', operator: 'starts_with', value: 'pre_a' },
      ],
      () => delegate,
    )
    expect(intersected).toEqual([{ id: { in: ['1'] } }])

    const empty = await exactWhereChunks(
      table,
      [{ field: 'label', operator: 'ends_with', value: 'nope' }],
      () => delegate,
    )
    expect(empty).toEqual([{ id: { in: [] } }])

    const orOk = await exactWhereChunks(
      table,
      [
        { field: 'label', operator: 'contains', value: '50%' },
        { field: 'tag', operator: 'contains', value: 'pre_a', connector: 'OR' },
      ],
      () => delegate,
      { chunkSize: 5 },
    )
    expect(orOk).toHaveLength(1)

    await expect(
      exactWhereChunks(
        table,
        [
          { field: 'label', operator: 'contains', value: '50%' },
          { field: 'tag', operator: 'contains', value: 'pre_a', connector: 'OR' },
        ],
        () => delegate,
        { chunkSize: 1 },
      ),
    ).rejects.toBeInstanceOf(AuthwardError)
  })

  it('merges multi-chunk findMany results with sorting, nulls, numbers, and dates', async () => {
    const rows: Row[] = Array.from({ length: 600 }, (_, i) => ({
      id: `id-${String(i).padStart(4, '0')}`,
      label: '50%_item',
      score: i % 10,
    }))
    const delegate = makeDelegate(rows)
    const adapter = prismaAdapter({ item: delegate }, { provider: 'sqlite' })
    adapter.setup?.(SETUP)

    const paged = await adapter.findMany({
      model: 'item',
      where: [{ field: 'label', operator: 'contains', value: '50%' }],
      sortBy: { field: 'score', direction: 'desc' },
      offset: 2,
      limit: 5,
    })
    expect(paged).toHaveLength(5)
    expect(Number(paged[0]?.score)).toBeGreaterThanOrEqual(Number(paged[4]?.score))

    const d1 = new Date('2026-01-01T00:00:00Z')
    const d2 = new Date('2026-02-01T00:00:00Z')
    const mixed: Row[] = [
      { id: 'c', createdAt: d2, n: 2, s: 'b' },
      { id: 'a', createdAt: null, n: null, s: null },
      { id: 'b', createdAt: d1, n: 2, s: 'a' },
      { id: 'd', createdAt: d1, n: 1, s: 'a' },
    ]
    expect(
      sortAndSlice(mixed, 'id', { field: 'createdAt', direction: 'asc' }, 0, 4).map((r) => r.id),
    ).toEqual(['a', 'b', 'd', 'c'])
    expect(
      sortAndSlice(mixed, 'id', { field: 'n', direction: 'desc' }, 0, 4).map((r) => r.id),
    ).toEqual(['b', 'c', 'd', 'a'])
    expect(sortAndSlice(mixed, 'id', undefined, 1, undefined).map((r) => r.id)).toEqual([
      'b',
      'c',
      'd',
    ])
  })
})
