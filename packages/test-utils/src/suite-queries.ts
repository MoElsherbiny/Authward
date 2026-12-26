import type { Where } from '@authward/core'
import { expect, it } from 'vitest'
import type { SuiteContext } from './adapter-suite'
import { ITEM, item } from './suite-schema'

const labels = ['apple', 'apricot', 'banana', '50%_off', 'cherry']

/** Where operators, connectors, sorting and paging. */
export function queryCases({ adapter }: SuiteContext): void {
  const seed = async (): Promise<void> => {
    for (const [index, label] of labels.entries())
      await adapter().create({
        model: ITEM,
        data: item({
          label,
          score: (index + 1) * 10,
          note: index % 2 === 0 ? 'even' : null,
          happened_at: new Date(Date.UTC(2026, index, 1)),
        }),
      })
  }
  const labelsWhere = async (where: Where[]): Promise<string[]> => {
    const rows = await adapter().findMany({
      model: ITEM,
      where,
      sortBy: { field: 'score', direction: 'asc' },
    })
    return rows.map((row) => String(row.label))
  }

  it.each<[string, Where[], string[]]>([
    ['eq', [{ field: 'label', value: 'banana' }], ['banana']],
    [
      'ne',
      [{ field: 'label', value: 'banana', operator: 'ne' }],
      ['apple', 'apricot', '50%_off', 'cherry'],
    ],
    ['lt', [{ field: 'score', value: 30, operator: 'lt' }], ['apple', 'apricot']],
    ['lte', [{ field: 'score', value: 30, operator: 'lte' }], ['apple', 'apricot', 'banana']],
    ['gt', [{ field: 'score', value: 30, operator: 'gt' }], ['50%_off', 'cherry']],
    ['gte', [{ field: 'score', value: 40, operator: 'gte' }], ['50%_off', 'cherry']],
    ['in', [{ field: 'label', value: ['apple', 'cherry'], operator: 'in' }], ['apple', 'cherry']],
    ['empty in', [{ field: 'label', value: [], operator: 'in' }], []],
    [
      'not_in',
      [{ field: 'score', value: [10, 20], operator: 'not_in' }],
      ['banana', '50%_off', 'cherry'],
    ],
    ['contains', [{ field: 'label', value: 'an', operator: 'contains' }], ['banana']],
    [
      'starts_with',
      [{ field: 'label', value: 'ap', operator: 'starts_with' }],
      ['apple', 'apricot'],
    ],
    ['ends_with', [{ field: 'label', value: 'y', operator: 'ends_with' }], ['cherry']],
    ['literal % and _', [{ field: 'label', value: '%_', operator: 'contains' }], ['50%_off']],
    ['null', [{ field: 'note', value: null }], ['apricot', '50%_off']],
    ['not null', [{ field: 'note', value: null, operator: 'ne' }], ['apple', 'banana', 'cherry']],
    [
      'dates',
      [{ field: 'happened_at', value: new Date(Date.UTC(2026, 1, 15)), operator: 'lt' }],
      ['apple', 'apricot'],
    ],
    ['booleans', [{ field: 'active', value: true }], labels],
  ])('filters with %s', async (_name, where, expected) => {
    await seed()

    expect(await labelsWhere(where)).toEqual(expected)
  })

  it('joins conditions with AND, and with OR when asked', async () => {
    await seed()

    const both = await labelsWhere([
      { field: 'score', value: 10, operator: 'gt' },
      { field: 'note', value: 'even' },
    ])
    const either = await labelsWhere([
      { field: 'label', value: 'apple' },
      { field: 'label', value: 'cherry', connector: 'OR' },
    ])

    expect(both).toEqual(['banana', 'cherry'])
    expect(either).toEqual(['apple', 'cherry'])
  })

  it('sorts, limits and skips', async () => {
    await seed()

    const rows = await adapter().findMany({
      model: ITEM,
      sortBy: { field: 'score', direction: 'desc' },
      limit: 2,
      offset: 1,
    })
    const all = await adapter().findMany({ model: ITEM })

    expect(rows.map((row) => row.label)).toEqual(['50%_off', 'banana'])
    expect(all).toHaveLength(labels.length)
  })

  it('stores and queries SQL-injection, Unicode and RTL strings safely', async () => {
    const tricky = [
      "'; DROP TABLE suite_item; --",
      '" OR 1=1 --',
      'مرحبا بالعالم — עברית',
      'naïve café 日本語 🔐',
    ]
    for (const label of tricky) await adapter().create({ model: ITEM, data: item({ label }) })

    for (const label of tricky) {
      const found = await adapter().findOne({
        model: ITEM,
        where: [{ field: 'label', value: label }],
      })
      expect(found?.label).toBe(label)
    }
    expect(await adapter().count({ model: ITEM })).toBe(tricky.length)
  })
}
