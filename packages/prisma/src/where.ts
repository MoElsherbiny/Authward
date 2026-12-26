import type { TableDefinition, Where } from '@authward/core'

/** A Prisma `where` object. */
export type PrismaWhere = Record<string, unknown>

const PRISMA_OPERATOR = {
  lt: 'lt',
  lte: 'lte',
  gt: 'gt',
  gte: 'gte',
  in: 'in',
  contains: 'contains',
  starts_with: 'startsWith',
  ends_with: 'endsWith',
} as const

/** Prisma's text filters use LIKE with `\\` as the escape, so wildcards are escaped. */
function literal(value: unknown): string {
  return String(value).replace(/[\\%_]/g, (character) => `\\${character}`)
}

// "Not equal" and "not in" keep rows where the column is null, as the memory adapter
// does. Prisma refuses a null test on a required column, which can't be null anyway.
function orNull(field: string, filter: unknown, nullable: boolean): PrismaWhere {
  return nullable ? { OR: [{ [field]: filter }, { [field]: null }] } : { [field]: filter }
}

function condition(clause: Where, nullable: boolean, escapes: boolean): PrismaWhere {
  const { field, value } = clause
  const operator = clause.operator ?? 'eq'
  switch (operator) {
    case 'eq':
      return { [field]: value }
    case 'ne':
      return value === null ? { [field]: { not: null } } : orNull(field, { not: value }, nullable)
    case 'not_in':
      return orNull(field, { notIn: value }, nullable)
    case 'contains':
    case 'starts_with':
    case 'ends_with':
      return { [field]: { [PRISMA_OPERATOR[operator]]: escapes ? literal(value) : String(value) } }
    default:
      return { [field]: { [PRISMA_OPERATOR[operator]]: value } }
  }
}

/**
 * Turns Authward where clauses into a Prisma `where` object, read left to right:
 * each joins the result so far with AND, or OR when its connector says so. Prisma
 * sends every value as a bound parameter.
 * @param escapes whether the database reads a backslash before a wildcard as an escape
 */
export function buildWhere(
  table: TableDefinition,
  where: readonly Where[],
  escapes: boolean,
): PrismaWhere {
  let result: PrismaWhere | undefined
  for (const clause of where) {
    const column = table.columns.find((candidate) => candidate.name === clause.field)
    const next = condition(clause, !(column?.required || column?.primaryKey), escapes)
    if (!result) result = next
    else result = clause.connector === 'OR' ? { OR: [result, next] } : { AND: [result, next] }
  }
  return result ?? {}
}
