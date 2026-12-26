import type { Where } from '@authward/core'
import {
  and,
  type Column,
  eq,
  gt,
  gte,
  inArray,
  is,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { MySqlChar, MySqlText, MySqlVarChar } from 'drizzle-orm/mysql-core'
import type { DrizzleProvider } from './runtime-tables'

/** Escapes LIKE wildcards with `!`, which needs no quoting in any SQL dialect. */
export function likePattern(value: unknown, before: string, after: string): string {
  const escaped = String(value).replace(/[!%_]/g, (character) => `!${character}`)
  return `${before}${escaped}${after}`
}

const like = (column: Column | SQL, pattern: string): SQL =>
  sql`${column} like ${pattern} escape '!'`

function sqliteText(column: Column, clause: Where): SQL {
  const text = String(clause.value)
  if (text === '') return isNotNull(column)
  if (clause.operator === 'contains') return sql`instr(${column}, ${text}) > 0`
  if (clause.operator === 'starts_with') return sql`substr(${column}, 1, length(${text})) = ${text}`
  return sql`substr(${column}, -length(${text})) = ${text}`
}

const isMysqlText = (column: Column): boolean =>
  is(column, MySqlVarChar) || is(column, MySqlText) || is(column, MySqlChar)

// MySQL's default collation ignores letter case and accents, so `exámple.com` would match
// `example.com`. drizzle-kit can't set a column's collation, so the query compares again, byte
// by byte. The plain comparison stays beside it to use the index.
const exact = (column: Column): SQL => sql`convert(${column} using utf8mb4) collate utf8mb4_bin`

function mysqlText(column: Column, clause: Where): SQL {
  const { value } = clause
  const list = (values: unknown): SQL =>
    sql.join(
      (values as unknown[]).map((item) => sql`${item}`),
      sql`, `,
    )
  switch (clause.operator ?? 'eq') {
    case 'eq':
      return and(eq(column, value), sql`${exact(column)} = ${value}`) as SQL
    case 'ne':
      return or(sql`${exact(column)} <> ${value}`, isNull(column)) as SQL
    case 'in':
      return and(
        inArray(column, value as unknown[]),
        sql`${exact(column)} in (${list(value)})`,
      ) as SQL
    case 'not_in':
      return or(sql`${exact(column)} not in (${list(value)})`, isNull(column)) as SQL
    case 'contains':
      return like(exact(column), likePattern(value, '%', '%'))
    case 'starts_with':
      return like(exact(column), likePattern(value, '', '%'))
    default:
      return like(exact(column), likePattern(value, '%', ''))
  }
}

const COMPARES_ORDER = new Set(['lt', 'lte', 'gt', 'gte'])

/** Whether a clause needs {@link mysqlText}: text, compared with something. */
function needsExact(column: Column, { operator = 'eq', value }: Where): boolean {
  if (!isMysqlText(column) || value === null || COMPARES_ORDER.has(operator)) return false
  return !(Array.isArray(value) && value.length === 0)
}

function condition(column: Column, clause: Where, provider?: DrizzleProvider): SQL {
  if (needsExact(column, clause)) return mysqlText(column, clause)
  const value = clause.value
  const operator = clause.operator ?? 'eq'
  if (
    provider === 'sqlite' &&
    (operator === 'contains' || operator === 'starts_with' || operator === 'ends_with')
  ) {
    return sqliteText(column, clause)
  }
  switch (operator) {
    case 'eq':
      return value === null ? isNull(column) : eq(column, value)
    case 'ne':
      // "Not equal" keeps rows where the column is null, as the memory adapter does.
      return value === null ? isNotNull(column) : (or(ne(column, value), isNull(column)) as SQL)
    case 'lt':
      return lt(column, value)
    case 'lte':
      return lte(column, value)
    case 'gt':
      return gt(column, value)
    case 'gte':
      return gte(column, value)
    case 'in':
      return (value as unknown[]).length === 0 ? sql`1 = 0` : inArray(column, value as unknown[])
    case 'not_in':
      return (value as unknown[]).length === 0
        ? sql`1 = 1`
        : (or(notInArray(column, value as unknown[]), isNull(column)) as SQL)
    case 'contains':
      return like(column, likePattern(value, '%', '%'))
    case 'starts_with':
      return like(column, likePattern(value, '', '%'))
    default:
      return like(column, likePattern(value, '%', ''))
  }
}

/** Builds one Drizzle condition from where clauses, read left to right with AND or OR. */
export function buildWhere(
  where: readonly Where[],
  columnOf: (name: string) => Column,
  provider?: DrizzleProvider,
): SQL | undefined {
  let result: SQL | undefined
  for (const clause of where) {
    const next = condition(columnOf(clause.field), clause, provider)
    if (!result) result = next
    else result = (clause.connector === 'OR' ? or(result, next) : and(result, next)) as SQL
  }
  return result
}
