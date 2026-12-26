import type { Where } from '@authward/core'
import { type RawBuilder, sql } from 'kysely'
import type { KyselyDatabaseType } from './database-type'

type Condition = RawBuilder<boolean>

const COMPARE = { lt: '<', lte: '<=', gt: '>', gte: '>=' } as const

/** Escapes LIKE wildcards with `!`, which needs no quoting in any SQL dialect. */
export function likePattern(value: unknown, before: string, after: string): string {
  const escaped = String(value).replace(/[!%_[]/g, (character) => `!${character}`)
  return `${before}${escaped}${after}`
}

function list(values: unknown): RawBuilder<unknown> {
  return sql.join((values as unknown[]).map((value) => sql`${value}`))
}

function equality(column: RawBuilder<unknown>, clause: Where, negate: boolean): Condition {
  if (clause.value === null)
    return negate ? sql<boolean>`${column} is not null` : sql<boolean>`${column} is null`
  // "Not equal" keeps rows where the column is null, as the memory adapter does.
  return negate
    ? sql<boolean>`(${column} <> ${clause.value} or ${column} is null)`
    : sql<boolean>`${column} = ${clause.value}`
}

function membership(column: RawBuilder<unknown>, values: unknown[], negate: boolean): Condition {
  if (values.length === 0) return negate ? sql<boolean>`1 = 1` : sql<boolean>`1 = 0`
  return negate
    ? sql<boolean>`(${column} not in (${list(values)}) or ${column} is null)`
    : sql<boolean>`${column} in (${list(values)})`
}

function like(column: RawBuilder<unknown>, pattern: string): Condition {
  return sql<boolean>`${column} like ${pattern} escape '!'`
}

function sqliteText(
  column: RawBuilder<unknown>,
  operator: 'contains' | 'starts_with' | 'ends_with',
  value: unknown,
): Condition {
  const text = String(value)
  if (text === '') return sql<boolean>`${column} is not null`
  if (operator === 'contains') return sql<boolean>`instr(${column}, ${text}) > 0`
  if (operator === 'starts_with')
    return sql<boolean>`substr(${column}, 1, length(${text})) = ${text}`
  return sql<boolean>`substr(${column}, -length(${text})) = ${text}`
}

function condition(clause: Where, type?: KyselyDatabaseType): Condition {
  const column = sql.ref(clause.field)
  const operator = clause.operator ?? 'eq'
  if (
    type === 'sqlite' &&
    (operator === 'contains' || operator === 'starts_with' || operator === 'ends_with')
  ) {
    return sqliteText(column, operator, clause.value)
  }
  switch (operator) {
    case 'eq':
    case 'ne':
      return equality(column, clause, operator === 'ne')
    case 'in':
    case 'not_in':
      return membership(column, clause.value as unknown[], operator === 'not_in')
    case 'contains':
      return like(column, likePattern(clause.value, '%', '%'))
    case 'starts_with':
      return like(column, likePattern(clause.value, '', '%'))
    case 'ends_with':
      return like(column, likePattern(clause.value, '%', ''))
    default:
      return sql<boolean>`${column} ${sql.raw(COMPARE[operator])} ${clause.value}`
  }
}

/**
 * Builds one parameterized condition from Authward where clauses, read left to
 * right: each joins the result so far with AND, or OR when its connector says so.
 * Column names are quoted identifiers and every value is a bound parameter.
 */
export function buildWhere(
  where: readonly Where[],
  type?: KyselyDatabaseType,
): Condition | undefined {
  let result: Condition | undefined
  for (const clause of where) {
    const next = condition(clause, type)
    if (!result) result = next
    else if (clause.connector === 'OR') result = sql<boolean>`(${result} or ${next})`
    else result = sql<boolean>`(${result} and ${next})`
  }
  return result
}
