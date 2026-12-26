import { describe, expect, it } from 'vitest'
import { compareRows, matchesWhere } from './where'

const row = { name: 'Ada Lovelace', age: 36, born: new Date('1815-12-10'), role: 'admin' }

describe('matchesWhere', () => {
  it.each([
    [{ field: 'role', value: 'admin' }, true],
    [{ field: 'role', value: 'user', operator: 'ne' as const }, true],
    [{ field: 'age', value: 40, operator: 'lt' as const }, true],
    [{ field: 'age', value: 36, operator: 'lte' as const }, true],
    [{ field: 'age', value: 36, operator: 'gt' as const }, false],
    [{ field: 'age', value: 36, operator: 'gte' as const }, true],
    [{ field: 'age', value: 'x', operator: 'lt' as const }, false],
    [{ field: 'born', value: new Date('1815-12-10'), operator: 'eq' as const }, true],
    [{ field: 'born', value: new Date('1900-01-01'), operator: 'lt' as const }, true],
    [{ field: 'role', value: ['admin', 'owner'], operator: 'in' as const }, true],
    [{ field: 'role', value: ['owner'], operator: 'not_in' as const }, true],
    [{ field: 'role', value: 'owner', operator: 'in' as const }, false],
    [{ field: 'name', value: 'Love', operator: 'contains' as const }, true],
    [{ field: 'name', value: 'Ada', operator: 'starts_with' as const }, true],
    [{ field: 'name', value: 'lace', operator: 'ends_with' as const }, true],
    [{ field: 'age', value: 3, operator: 'contains' as const }, false],
    [{ field: 'age', value: 3, operator: 'unknown' as never }, false],
  ])('checks %o', (where, expected) => {
    // Act
    const result = matchesWhere(row, [where])

    // Assert
    expect(result).toBe(expected)
  })

  it('joins with AND by default and with OR when asked', () => {
    // Arrange
    const and = [
      { field: 'role', value: 'user' },
      { field: 'age', value: 36 },
    ]
    const or = [
      { field: 'role', value: 'user' },
      { field: 'age', value: 36, connector: 'OR' as const },
    ]

    // Act and assert
    expect(matchesWhere(row, and)).toBe(false)
    expect(matchesWhere(row, or)).toBe(true)
  })

  it('matches every row when there are no conditions', () => {
    expect(matchesWhere(row)).toBe(true)
  })
})

describe('compareRows', () => {
  it('orders numbers, strings and dates, with missing values last', () => {
    expect(compareRows({ a: 1 }, { a: 2 }, 'a')).toBeLessThan(0)
    expect(compareRows({ a: 'b' }, { a: 'a' }, 'a')).toBeGreaterThan(0)
    expect(compareRows({ a: new Date(1) }, { a: new Date(2) }, 'a')).toBeLessThan(0)
    expect(compareRows({}, { a: 1 }, 'a')).toBe(1)
    expect(compareRows({ a: 1 }, {}, 'a')).toBe(-1)
    expect(compareRows({ a: true }, { a: false }, 'a')).toBe(0)
  })
})
