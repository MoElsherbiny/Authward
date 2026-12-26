import { describe, expect, it } from 'vitest'
import { buildFilter, escapeRegExp } from './filter'

describe('buildFilter', () => {
  it('matches nothing out when there are no clauses', () => {
    // Act and assert
    expect(buildFilter([])).toEqual({})
  })

  it('keeps values under an operator, so an object is never read as a query', () => {
    // Act
    const filter = buildFilter([{ field: 'email', value: { $gt: '' } }])

    // Assert
    expect(filter).toEqual({ email: { $eq: { $gt: '' } } })
  })

  it('stores id in _id', () => {
    // Act and assert
    expect(buildFilter([{ field: 'id', value: 'a', operator: 'ne' }])).toEqual({
      _id: { $ne: 'a' },
    })
  })

  it('maps every comparison operator', () => {
    // Act
    const filters = (['lt', 'lte', 'gt', 'gte', 'in', 'not_in'] as const).map((operator) =>
      buildFilter([{ field: 'n', value: 1, operator }]),
    )

    // Assert
    expect(filters).toEqual([
      { n: { $lt: 1 } },
      { n: { $lte: 1 } },
      { n: { $gt: 1 } },
      { n: { $gte: 1 } },
      { n: { $in: 1 } },
      { n: { $nin: 1 } },
    ])
  })

  it('matches text literally', () => {
    // Act
    const [contains, starts, ends] = (['contains', 'starts_with', 'ends_with'] as const).map(
      (operator) => buildFilter([{ field: 'label', value: 'a.b*', operator }]).label,
    )

    // Assert
    expect(contains).toEqual({ $regex: 'a\\.b\\*' })
    expect(starts).toEqual({ $regex: '\\Aa\\.b\\*' })
    expect(ends).toEqual({ $regex: 'a\\.b\\*\\z' })
  })

  it('joins clauses left to right with AND and OR', () => {
    // Act
    const filter = buildFilter([
      { field: 'a', value: 1 },
      { field: 'b', value: 2, connector: 'OR' },
      { field: 'c', value: 3 },
    ])

    // Assert
    expect(filter).toEqual({
      $and: [{ $or: [{ a: { $eq: 1 } }, { b: { $eq: 2 } }] }, { c: { $eq: 3 } }],
    })
  })
})

describe('escapeRegExp', () => {
  it('escapes every special character', () => {
    // Act
    const pattern = new RegExp(`^${escapeRegExp('50%_off (1+1)? [x] ^$|\\/')}$`)

    // Assert
    expect(pattern.test('50%_off (1+1)? [x] ^$|\\/')).toBe(true)
  })
})
