import type { Where } from '@authward/core'

/** A MongoDB query filter. */
export type Filter = Record<string, unknown>

const MONGO_OPERATOR = {
  eq: '$eq',
  ne: '$ne',
  lt: '$lt',
  lte: '$lte',
  gt: '$gt',
  gte: '$gte',
  in: '$in',
  not_in: '$nin',
} as const

/** The `id` field lives in MongoDB's `_id`. */
export function mongoField(field: string): string {
  return field === 'id' ? '_id' : field
}

/** Escapes every regular expression character and NUL bytes, so text is matched literally. */
export function escapeRegExp(value: unknown): string {
  return String(value)
    .replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
    .replace(/\0/g, '\\x00')
}

function textMatch(operator: 'contains' | 'starts_with' | 'ends_with', value: unknown): string {
  const text = escapeRegExp(value)
  if (operator === 'starts_with') return `\\A${text}`
  if (operator === 'ends_with') return `${text}\\z`
  return text
}

// `$ne` and `$nin` also match documents where the field is null or missing, which is
// what the memory adapter does for "not equal" and "not in".
function condition(clause: Where): Filter {
  const field = mongoField(clause.field)
  const operator = clause.operator ?? 'eq'
  switch (operator) {
    case 'contains':
    case 'starts_with':
    case 'ends_with':
      return { [field]: { $regex: textMatch(operator, clause.value) } }
    default:
      return { [field]: { [MONGO_OPERATOR[operator]]: clause.value } }
  }
}

/**
 * Turns Authward where clauses into a MongoDB filter, read left to right: each joins
 * the result so far with `$and`, or `$or` when its connector says so. Values are never
 * read as operators, because every value sits under an operator the adapter chose.
 */
export function buildFilter(where: readonly Where[]): Filter {
  let result: Filter | undefined
  for (const clause of where) {
    const next = condition(clause)
    if (!result) result = next
    else result = clause.connector === 'OR' ? { $or: [result, next] } : { $and: [result, next] }
  }
  return result ?? {}
}
