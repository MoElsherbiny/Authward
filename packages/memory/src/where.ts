import type { Row, Where } from '@authward/core'

/** A missing field reads as null, as a column the row never set does in SQL. */
function comparable(value: unknown): unknown {
  if (value === undefined) return null
  return value instanceof Date ? value.getTime() : value
}

function compare(left: unknown, right: unknown): number | null {
  const a = comparable(left)
  const b = comparable(right)
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0
  return null
}

function ordered(
  actual: unknown,
  expected: unknown,
  check: (difference: number) => boolean,
): boolean {
  const difference = compare(actual, expected)
  return difference !== null && check(difference)
}

function test(row: Row, where: Where): boolean {
  const actual = row[where.field]
  const expected = where.value
  switch (where.operator ?? 'eq') {
    case 'eq':
      return comparable(actual) === comparable(expected)
    case 'ne':
      return comparable(actual) !== comparable(expected)
    case 'lt':
      return ordered(actual, expected, (c) => c < 0)
    case 'lte':
      return ordered(actual, expected, (c) => c <= 0)
    case 'gt':
      return ordered(actual, expected, (c) => c > 0)
    case 'gte':
      return ordered(actual, expected, (c) => c >= 0)
    case 'in':
      return Array.isArray(expected) && expected.map(comparable).includes(comparable(actual))
    case 'not_in':
      return Array.isArray(expected) && !expected.map(comparable).includes(comparable(actual))
    case 'contains':
      return typeof actual === 'string' && typeof expected === 'string' && actual.includes(expected)
    case 'starts_with':
      return (
        typeof actual === 'string' && typeof expected === 'string' && actual.startsWith(expected)
      )
    case 'ends_with':
      return typeof actual === 'string' && typeof expected === 'string' && actual.endsWith(expected)
    default:
      return false
  }
}

/**
 * True when a row meets the conditions. Conditions are read left to right: each one
 * joins the result so far with AND, or with OR when its `connector` is `OR`.
 */
export function matchesWhere(row: Row, where: readonly Where[] = []): boolean {
  let result = true
  for (const [index, condition] of where.entries()) {
    const passed = test(row, condition)
    if (index === 0) result = passed
    else if (condition.connector === 'OR') result = result || passed
    else result = result && passed
  }
  return result
}

/** Compares two rows on one field for sorting. Missing values sort last. */
export function compareRows(a: Row, b: Row, field: string): number {
  const left = a[field]
  const right = b[field]
  if (left === right) return 0
  if (left === undefined || left === null) return 1
  if (right === undefined || right === null) return -1
  return compare(left, right) ?? 0
}
