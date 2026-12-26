import { AuthwardError } from '../../src/domain/errors'
import type { Adapter, Row, SortBy, Where } from '../../src/storage/adapter'

/**
 * A tiny adapter for core tests. It supports the conditions core uses, joined with AND only.
 * The full adapter lives in @authward/memory, which core cannot depend on.
 */
export function fakeAdapter(
  tables: Record<string, Row[]> = {},
): Adapter & { tables: Record<string, Row[]> } {
  const rows = (model: string): Row[] => {
    tables[model] ??= []
    return tables[model]
  }
  const num = (value: unknown): number => (value instanceof Date ? value.getTime() : Number(value))
  const test = (row: Row, w: Where): boolean => {
    if (w.operator === 'in') return (w.value as unknown[]).includes(row[w.field])
    if (w.operator === 'not_in') return !(w.value as unknown[]).includes(row[w.field])
    if (w.operator === 'gt') return String(row[w.field]) > String(w.value)
    if (w.operator === 'starts_with') return String(row[w.field]).startsWith(String(w.value))
    if (w.operator === 'ends_with') return String(row[w.field]).endsWith(String(w.value))
    if (w.operator === 'lt') return num(row[w.field]) < num(w.value)
    return row[w.field] === w.value
  }
  const matches = (row: Row, where: readonly Where[]): boolean => where.every((w) => test(row, w))

  const compare = (a: unknown, b: unknown, { direction }: SortBy): number => {
    const order = a instanceof Date ? num(a) - num(b) : String(a) < String(b) ? -1 : 1
    return direction === 'desc' ? -order : order
  }

  return {
    id: 'fake',
    tables,
    async create({ model, data }) {
      const row = { ...data }
      // The one unique column core relies on to make single-use claims.
      if (row.valueHash && rows(model).some((r) => r.valueHash === row.valueHash))
        throw new AuthwardError('CONFLICT')
      rows(model).push(row)
      return { ...row }
    },
    async findOne({ model, where }) {
      const row = rows(model).find((r) => matches(r, where))
      return row ? { ...row } : null
    },
    async findMany({ model, where = [], limit, sortBy }) {
      return rows(model)
        .filter((r) => matches(r, where))
        .sort((a, b) => (sortBy ? compare(a[sortBy.field], b[sortBy.field], sortBy) : 0))
        .slice(0, limit)
        .map((r) => ({ ...r }))
    },
    async update({ model, where, update }) {
      const row = rows(model).find((r) => matches(r, where))
      if (!row) return null
      Object.assign(row, update)
      return { ...row }
    },
    async updateMany({ model, where, update }) {
      const found = rows(model).filter((r) => matches(r, where))
      for (const row of found) Object.assign(row, update)
      return found.length
    },
    async delete({ model, where }) {
      const index = rows(model).findIndex((r) => matches(r, where))
      if (index >= 0) rows(model).splice(index, 1)
    },
    async deleteMany({ model, where }) {
      const before = rows(model).length
      tables[model] = rows(model).filter((r) => !matches(r, where))
      return before - rows(model).length
    },
    async count({ model, where = [] }) {
      return rows(model).filter((r) => matches(r, where)).length
    },
  }
}

/** A secret that passes every start-up check. Test use only. */
export const TEST_SECRET = 'k9X2mQ7vL4pR8sT1wY6zA3bC5dE0fG2hJ7nM'
