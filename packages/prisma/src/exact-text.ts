import {
  AuthwardError,
  type Row,
  type SortBy,
  type TableDefinition,
  type Where,
} from '@authward/core'
import type { Delegate } from './client'
import type { PrismaProvider } from './prisma-schema'
import { buildWhere, type PrismaWhere } from './where'

const TESTS: Readonly<Record<string, (text: string, part: string) => boolean>> = {
  contains: (text, part) => text.includes(part),
  starts_with: (text, part) => text.startsWith(part),
  ends_with: (text, part) => text.endsWith(part),
}

export const EXACT_PAGE_SIZE = 500
export const EXACT_MAX_SCAN = 10_000
export const EXACT_ID_CHUNK_SIZE = 500

export interface ExactTextLimits {
  readonly pageSize?: number
  readonly maxScan?: number
  readonly chunkSize?: number
}

const isTextFilter = ({ operator = 'eq' }: Where): boolean => operator in TESTS

/**
 * Fails closed: only providers known to support backslash escaping in Prisma LIKE return true.
 * `undefined`, `sqlite`, and `sqlserver` always fall back to exact JS filtering.
 */
export const escapesText = (provider: PrismaProvider | undefined): boolean =>
  provider === 'postgresql' || provider === 'mysql' || provider === 'cockroachdb'

async function scanMatchingIds(
  table: TableDefinition,
  clause: Where,
  others: readonly Where[],
  model: () => Delegate,
  pageSize: number,
  maxScan: number,
): Promise<unknown[]> {
  const id = table.columns[0]?.name ?? 'id'
  const part = String(clause.value)
  // `_` matches any single character, safely covering SQL Server brackets and backslashes.
  const loose = { ...clause, connector: 'AND' as const, value: part.replace(/[[\]\\]/g, '_') }
  const where = buildWhere(table, [...others, loose], false)
  const matches: unknown[] = []
  let scanned = 0
  for (;;) {
    const rows = await model().findMany({
      where,
      select: { [id]: true, [clause.field]: true },
      orderBy: [{ [id]: 'asc' }],
      take: pageSize,
      skip: scanned,
    })
    for (const row of rows) {
      const text = row[clause.field]
      if (typeof text === 'string' && TESTS[clause.operator ?? '']?.(text, part)) {
        matches.push(row[id])
      }
    }
    scanned += rows.length
    if (rows.length < pageSize) return matches
    if (scanned >= maxScan) {
      throw new AuthwardError('INTERNAL_ERROR', {
        message: 'Text search exceeded the safe scan limit.',
      })
    }
  }
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size))
  }
  return result
}

function intersectIds(lists: readonly (readonly unknown[])[]): unknown[] {
  const [first, ...rest] = lists
  if (!first) return []
  if (rest.length === 0) return [...first]
  const sets = rest.map((list) => new Set(list))
  return first.filter((item) => sets.every((set) => set.has(item)))
}

/**
 * Replaces text-matching clauses with exact JS-verified primary-key `in` filters, scanning
 * in bounded pages so unbounded tables cannot OOM.
 */
export async function exactText(
  table: TableDefinition,
  where: readonly Where[],
  model: () => Delegate,
  limits: ExactTextLimits = {},
): Promise<readonly Where[]> {
  if (!where.some(isTextFilter)) return where
  const id = table.columns[0]?.name ?? 'id'
  const pageSize = limits.pageSize ?? EXACT_PAGE_SIZE
  const maxScan = limits.maxScan ?? EXACT_MAX_SCAN
  const onlyAnd = where.every((clause) => clause.connector !== 'OR')
  const others = onlyAnd ? where.filter((clause) => !isTextFilter(clause)) : []
  return Promise.all(
    where.map(async (clause): Promise<Where> => {
      if (!isTextFilter(clause)) return clause
      const ids = await scanMatchingIds(table, clause, others, model, pageSize, maxScan)
      return {
        field: id,
        operator: 'in',
        value: ids,
        ...(clause.connector ? { connector: clause.connector } : {}),
      }
    }),
  )
}

/**
 * Builds one or more Prisma `where` chunks whose `in` lists stay within `chunkSize`,
 * avoiding database bind-parameter caps on large exact-text matches.
 */
export async function exactWhereChunks(
  table: TableDefinition,
  where: readonly Where[],
  model: () => Delegate,
  limits: ExactTextLimits = {},
): Promise<readonly PrismaWhere[]> {
  const chunkSize = limits.chunkSize ?? EXACT_ID_CHUNK_SIZE
  const resolved = await exactText(table, where, model, limits)
  const onlyAnd = where.every((clause) => clause.connector !== 'OR')
  const id = table.columns[0]?.name ?? 'id'
  const textIndices = where.flatMap((clause, index) => (isTextFilter(clause) ? [index] : []))
  if (textIndices.length === 0) return [buildWhere(table, resolved, false)]
  if (!onlyAnd) {
    for (const index of textIndices) {
      const ids = resolved[index]?.value
      if (Array.isArray(ids) && ids.length > chunkSize) {
        throw new AuthwardError('INTERNAL_ERROR', {
          message: 'Text search matched too many rows for an OR query.',
        })
      }
    }
    return [buildWhere(table, resolved, false)]
  }
  const ids = intersectIds(textIndices.map((index) => (resolved[index]?.value as unknown[]) ?? []))
  const others = where.filter((clause) => !isTextFilter(clause))
  if (ids.length === 0)
    return [buildWhere(table, [{ field: id, operator: 'in', value: [] }], false)]
  return chunk(ids, chunkSize).map((slice) =>
    buildWhere(table, [...others, { field: id, operator: 'in', value: slice }], false),
  )
}

function compareValues(left: unknown, right: unknown): number {
  if (left === right) return 0
  if (left === null || left === undefined) return -1
  if (right === null || right === undefined) return 1
  if (left instanceof Date && right instanceof Date) return left.getTime() - right.getTime()
  if (typeof left === 'number' && typeof right === 'number') return left - right
  return String(left) < String(right) ? -1 : 1
}

/** Merges rows collected across disjoint `exactWhereChunks` slices with stable ordering. */
export function sortAndSlice(
  rows: Row[],
  id: string,
  sortBy: SortBy | undefined,
  offset: number,
  limit: number | undefined,
): Row[] {
  const sorted = [...rows].sort((a, b) => {
    if (sortBy) {
      const dir = sortBy.direction === 'desc' ? -1 : 1
      const primary = compareValues(a[sortBy.field], b[sortBy.field]) * dir
      if (primary !== 0) return primary
    }
    return compareValues(a[id], b[id])
  })
  return sorted.slice(offset, limit === undefined ? undefined : offset + limit)
}
