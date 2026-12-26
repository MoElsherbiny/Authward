import {
  type Adapter,
  type AdapterSetup,
  AuthwardError,
  type Row,
  tableKeys,
  type Where,
} from '@authward/core'

/** What a database can leave out. The suites must notice and skip those checks. */
interface TableAdapterOptions {
  /** `false` for a driver without transactions. */
  readonly transactions?: boolean
  /** `false` for a driver without an atomic counter. */
  readonly increment?: boolean
}

const plain = (value: unknown): unknown =>
  value instanceof Date ? value.getTime() : (value ?? null)
const order = (a: unknown, b: unknown): number => {
  const [left, right] = [plain(a) as string | number, plain(b) as string | number]
  if (left === right) return 0
  return left < right ? -1 : 1
}

const operators: Record<string, (actual: unknown, wanted: unknown) => boolean> = {
  eq: (actual, wanted) => plain(actual) === plain(wanted),
  ne: (actual, wanted) => plain(actual) !== plain(wanted),
  lt: (actual, wanted) => order(actual, wanted) < 0,
  lte: (actual, wanted) => order(actual, wanted) <= 0,
  gt: (actual, wanted) => order(actual, wanted) > 0,
  gte: (actual, wanted) => order(actual, wanted) >= 0,
  in: (actual, wanted) => (wanted as unknown[]).includes(actual),
  not_in: (actual, wanted) => !(wanted as unknown[]).includes(actual),
  contains: (actual, wanted) => String(actual).includes(String(wanted)),
  starts_with: (actual, wanted) => String(actual).startsWith(String(wanted)),
  ends_with: (actual, wanted) => String(actual).endsWith(String(wanted)),
}

function matches(row: Row, where: readonly Where[] = []): boolean {
  return where.reduce((result, { field, value, operator = 'eq', connector }, index) => {
    const hit = operators[operator]?.(row[field], value) ?? false
    if (index === 0) return hit
    return connector === 'OR' ? result || hit : result && hit
  }, true)
}

/**
 * A small, correct adapter to run the suites against. `@authward/memory` can't be used here:
 * it depends on this package for its own tests.
 */
export function tableAdapter(options: TableAdapterOptions = {}): Adapter {
  let tables: Record<string, Row[]> = {}
  let setup: AdapterSetup | undefined
  let serial = 0
  const rows = (model: string): Row[] => {
    tables[model] ??= []
    return tables[model]
  }
  const find = (model: string, where?: readonly Where[]): Row[] =>
    rows(model).filter((row) => matches(row, where))
  const newId = (): string => {
    serial += 1
    return setup?.ids === 'serial' ? String(serial) : crypto.randomUUID()
  }

  const assertUnique = (model: string, row: Row, self?: Row): void => {
    const table = setup?.tables.find(({ name }) => name === model)
    const keys = table ? tableKeys(table).filter((key) => key.unique) : []
    for (const { columns } of keys) {
      if (columns.some((name) => plain(row[name]) === null)) continue
      const same = columns.map((field) => ({ field, value: row[field] }))
      if (find(model, same).some((other) => other !== self)) throw new AuthwardError('CONFLICT')
    }
  }
  const change = (model: string, found: Row[], patch: (row: Row) => Row): number => {
    for (const row of found) {
      const next = { ...row, ...patch(row) }
      assertUnique(model, next, row)
      Object.assign(row, structuredClone(next))
    }
    return found.length
  }

  const adapter: Adapter = {
    id: 'table',
    setup(given) {
      setup = given
    },
    async create({ model, data }) {
      const row = { ...structuredClone(data), id: data.id ?? newId() }
      assertUnique(model, row)
      rows(model).push(row)
      return structuredClone(row)
    },
    async findOne({ model, where }) {
      return structuredClone(find(model, where)[0] ?? null)
    },
    async findMany({ model, where, limit = Number.POSITIVE_INFINITY, offset = 0, sortBy }) {
      const direction = sortBy?.direction === 'desc' ? -1 : 1
      const sorted = find(model, where).sort(
        (a, b) =>
          (sortBy ? order(a[sortBy.field], b[sortBy.field]) * direction : 0) || order(a.id, b.id),
      )
      return structuredClone(sorted.slice(offset, offset + limit))
    },
    async update({ model, where, update }) {
      const [row] = find(model, where)
      if (!row) return null
      change(model, [row], () => update)
      return structuredClone(row)
    },
    async updateMany({ model, where, update }) {
      return change(model, find(model, where), () => update)
    },
    async delete({ model, where }) {
      const [row] = find(model, where)
      tables[model] = rows(model).filter((other) => other !== row)
    },
    async deleteMany({ model, where }) {
      const gone = find(model, where)
      tables[model] = rows(model).filter((row) => !gone.includes(row))
      return gone.length
    },
    async count({ model, where }) {
      return find(model, where).length
    },
  }
  return {
    ...adapter,
    ...(options.increment === false
      ? {}
      : {
          increment: async ({ model, where, field, amount, update = {} }) =>
            change(model, find(model, where), (row) => ({
              ...update,
              [field]: Number(row[field] ?? 0) + amount,
            })),
        }),
    ...(options.transactions === false
      ? {}
      : {
          async transaction(run) {
            const before = structuredClone(tables)
            try {
              return await run(adapter)
            } catch (error) {
              tables = before
              throw error
            }
          },
        }),
  }
}
